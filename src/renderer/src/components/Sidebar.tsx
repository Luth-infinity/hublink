import * as React from 'react';
import { ChevronRight, Compass, EyeOff, Moon, Plus, Puzzle, Settings, Star, X } from 'lucide-react';
import type { Account, AccountView, Favorite, MenuItem, Service, Tab, Update } from '@/types';
import { cn, hostOf } from '@/lib/utils';
import { useFlip } from '@/lib/flip';
import { useSelectionGlissee } from '@/lib/glissiere';
import { useOptimiste } from '@/lib/optimiste';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { AccountAvatar } from '@/components/AccountAvatar';
import { ServiceIcon } from '@/components/ServiceIcon';
import { AccountSwitch } from '@/components/AccountSwitch';
import { ModeSwitch } from '@/components/ModeSwitch';
import { UpdateBadge } from '@/components/UpdateBadge';
import { repereLisible } from '@/lib/couleur';
import { t } from '@/lib/i18n';

type Props = {
  /** Seulement pour que `React.memo` laisse passer un changement de langue. */
  lang: string;
  services: Service[];
  accounts: Account[];
  activeServiceId: string | null;
  /** Comptes affichés : vide = tous. */
  activeAccountIds: string[];
  views: AccountView[];
  unreadByAccount: Record<string, number>;
  onFilterAccount: (ids: string[]) => void;
  /** Mode rail : icônes seules, pour rendre de la largeur à la page web. */
  collapsed: boolean;
  /** Identifiants des services libérés de la mémoire. */
  sleeping: string[];
  isDark: boolean;
  onSelectService: (id: string) => void;
  /** Ouvre un service dans l'autre moitié de la zone (écran partagé). */
  onOpenSplit: (id: string) => void;
  /** Le service affiché de l'autre côté de l'écran partagé, s'il y en a un. */
  serviceACote: string | null;
  onAddService: () => void;
  onEditService: (service: Service) => void;
  onRemoveService: (service: Service) => void;
  onReloadService: (service: Service) => void;
  onSleepService: (service: Service) => void;
  onToggleLinkPolicy: (service: Service) => void;
  /** Déplace `draggedId` à la place de `targetId` dans l'ordre global. */
  onReorder: (draggedId: string, targetId: string) => void;
  onOpenSettings: () => void;
  /** Le menu des comptes mène droit à leur section des Paramètres. */
  onManageAccounts: () => void;
  /** Navigateur neutre : les onglets remplacent les services. */
  browserMode: boolean;
  tabs: Tab[];
  activeTabId: string | null;
  onToggleBrowser: (on: boolean) => void;
  onSelectTab: (id: string) => void;
  onCloseTab: (id: string) => void;
  onAddTab: () => void;
  /** Masque les comptes autres que celui affiché, pour un partage d'écran. */
  discreet: boolean;
  onToggleDiscreet: (on: boolean) => void;
  /** Mise à jour disponible, proposée sous les onglets. */
  update: Update | null;
  /** Comptes repliés dans la vue « Tous ». */
  collapsedAccounts: string[];
  onToggleAccountCollapsed: (id: string, collapsed: boolean) => void;
  /** Déplace `draggedId` à la place de `targetId` dans l'ordre des comptes. */
  onReorderAccounts: (draggedId: string, targetId: string) => void;
  favorites: Favorite[];
  onOpenFavorite: (id: string) => void;
  onRemoveFavorite: (id: string) => void;
  /** Aperçu de la page au survol d'un service ou d'un onglet. */
  apercus: boolean;
  /** Fonctions retirables : sans elles, leur bascule quitte le pied du panneau. */
  avecDiscretion: boolean;
  avecNavigateur: boolean;
};

type Survol = {
  onMouseOver: (e: React.MouseEvent) => void;
  onMouseLeave: () => void;
  onMouseDownCapture: () => void;
  onDragStartCapture: () => void;
  onScrollCapture: () => void;
};

/**
 * L'aperçu au survol, posé sur la racine du panneau : chaque ligne porte
 * `data-apercu`, on n'écoute qu'à un seul endroit.
 *
 * L'aperçu est dessiné par le calque : la page est une vue native, elle se
 * peindrait au-dessus de tout ce que le shell dessinerait à côté du panneau.
 * Il faut une pause avant le premier ; une fois ouvert, il suit le pointeur de
 * ligne en ligne presque sans attendre, comme une bulle d'aide qu'on promène.
 */
function useApercu(actif: boolean): Survol {
  const minuteur = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const montre = React.useRef<string | null>(null);
  const vise = React.useRef<string | null>(null);
  const fermeA = React.useRef(0);

  const cacher = React.useCallback(() => {
    clearTimeout(minuteur.current);
    vise.current = null;
    if (!montre.current) return;
    montre.current = null;
    fermeA.current = Date.now();
    window.hublink.apercu.cacher();
  }, []);

  React.useEffect(() => {
    if (!actif) cacher();
  }, [actif, cacher]);
  // Changer de fenêtre au clavier ne fait sortir le pointeur de nulle part.
  React.useEffect(() => {
    window.addEventListener('blur', cacher);
    return () => window.removeEventListener('blur', cacher);
  }, [cacher]);

  const onMouseOver = React.useCallback(
    (e: React.MouseEvent) => {
      if (!actif) return;
      const ligne = (e.target as HTMLElement).closest<HTMLElement>('[data-apercu]');
      const id = ligne?.dataset.apercu ?? null;
      if (id && id === (vise.current ?? montre.current)) return;
      clearTimeout(minuteur.current);
      if (!id || !ligne) return cacher();
      vise.current = id;
      const enBalayage = montre.current || Date.now() - fermeA.current < 300;
      minuteur.current = setTimeout(
        () => {
          vise.current = null;
          montre.current = id;
          const r = ligne.getBoundingClientRect();
          window.hublink.apercu.montrer(id, { x: r.left, y: r.top, width: r.width, height: r.height });
        },
        enBalayage ? 60 : 450
      );
    },
    [actif, cacher]
  );

  return {
    onMouseOver,
    onMouseLeave: cacher,
    onMouseDownCapture: cacher,
    onDragStartCapture: cacher,
    onScrollCapture: cacher
  };
}

function Badge({ count, className }: { count: number; className?: string }) {
  if (count <= 0) return null;
  return (
    <span
      className={cn(
        'grid min-w-[18px] shrink-0 animate-in zoom-in-50 place-items-center rounded-full bg-red-500 px-1 text-[10px] leading-[18px] font-bold text-white duration-200',
        className
      )}
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

// Les menus sont natifs : un menu HTML serait masqué par la vue web, qui est
// une vue native peinte au-dessus du shell.
async function popup(items: MenuItem[], actions: Record<string, () => void>) {
  const picked = await window.hublink.popupMenu(items);
  if (picked && actions[picked]) actions[picked]();
}

function SidebarImpl({
  services,
  accounts,
  activeServiceId,
  activeAccountIds,
  views,
  unreadByAccount,
  onFilterAccount,
  collapsed,
  sleeping,
  isDark,
  onSelectService,
  onOpenSplit,
  serviceACote,
  onAddService,
  onEditService,
  onRemoveService,
  onReloadService,
  onSleepService,
  onToggleLinkPolicy,
  onReorder,
  onOpenSettings,
  onManageAccounts,
  browserMode,
  tabs,
  activeTabId,
  onToggleBrowser,
  onSelectTab,
  onCloseTab,
  onAddTab,
  discreet,
  onToggleDiscreet,
  update,
  collapsedAccounts,
  onToggleAccountCollapsed,
  onReorderAccounts,
  favorites,
  onOpenFavorite,
  onRemoveFavorite,
  apercus,
  avecDiscretion,
  avecNavigateur
}: Props) {
  const survol = useApercu(apercus);
  const accountById = React.useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const [discret, changerDiscret] = useOptimiste(discreet, onToggleDiscreet);
  // Un seul compte affiché : la liste est plate. Tous, ou plusieurs : elle est
  // regroupée par compte.
  const seul = activeAccountIds.length === 1 ? activeAccountIds[0] : null;

  // Le compte qu'on est en train de montrer reste lisible, tous les autres sont
  // floutés. Le mode navigateur n'affiche aucun compte : l'interrupteur n'y est
  // donc pas proposé.
  const compteMontre =
    seul ??
    accountById.get(services.find((x) => x.id === activeServiceId)?.accountId ?? '')?.id ??
    null;

  // La valeur optimiste, pas celle du disque : le floutage doit tomber au clic,
  // pas au retour de l'IPC.
  const masque = React.useCallback(
    (accountId: string) => discret && accountId !== compteMontre,
    [discret, compteMontre]
  );

  // Le flou seul laisserait deviner la longueur d'un nom : on le double d'un
  // léger étirement des lettres.
  const FLOU = 'blur-[5px] tracking-tight select-none';
  const [dragging, setDragging] = React.useState<string | null>(null);
  const [dropTarget, setDropTarget] = React.useState<string | null>(null);
  // Le glissé des comptes est tenu à part de celui des services : partager
  // l'état ferait accepter un service comme cible de section, et l'inverse.
  const [dragAccount, setDragAccount] = React.useState<string | null>(null);
  const [dropAccount, setDropAccount] = React.useState<string | null>(null);
  const estPlie = React.useCallback(
    (id: string) => collapsedAccounts.includes(id),
    [collapsedAccounts]
  );

  // L'ordre des sections ET celui des services : réordonner l'un ou l'autre
  // doit faire glisser les lignes plutôt que les téléporter.
  const ordre = `${accounts.map((a) => a.id).join(',')}|${services.map((x) => x.id).join(',')}`;
  const flip = useFlip(ordre);
  // La sélection glisse d'une ligne à l'autre, au clic comme au raccourci
  // « précédent ». Changer de mode, de largeur ou de filtre remonte d'autres lignes.
  useSelectionGlissee(
    (browserMode ? activeTabId : activeServiceId) ?? '',
    `${browserMode}|${collapsed}|${activeAccountIds.join(',')}`
  );

  // Dès que plusieurs comptes sont affichés, les services sont regroupés par
  // compte : l'en-tête dit à qui ils appartiennent, ce qui rend inutile de le
  // répéter sous chacun. `services` arrive déjà filtré : un compte hors de la
  // sélection n'a aucun service, donc aucune section.
  const groups = React.useMemo(() => {
    if (seul) return null;
    return accounts
      .map((account) => ({ account, items: services.filter((s) => s.accountId === account.id) }))
      .filter((g) => g.items.length > 0);
  }, [accounts, services, seul]);

  const serviceMenu = (service: Service, index: number, total: number, siblings: Service[]) =>
    popup(
      [
        // Grisé pour le service déjà affiché : il ne peut pas être à côté de lui-même.
        {
          id: 'split',
          label: service.id === serviceACote ? t('Déjà affiché à côté') : t('Ouvrir à côté'),
          enabled: service.id !== activeServiceId && service.id !== serviceACote
        },
        { type: 'separator' },
        { id: 'up', label: t('Monter'), enabled: index > 0 },
        { id: 'down', label: t('Descendre'), enabled: index < total - 1 },
        { type: 'separator' },
        { id: 'reload', label: t('Recharger') },
        // Grisé s'il dort déjà : rien à libérer.
        { id: 'sleep', label: t('Mettre en sommeil'), enabled: !sleeping.includes(service.id) },
        { id: 'external', label: t('Ouvrir cette page dans le navigateur') },
        { id: 'password', label: t('Copier le mot de passe') },
        { type: 'separator' },
        {
          id: 'links',
          label:
            service.openLinks === 'app'
              ? t('Envoyer les liens vers le navigateur')
              : t('Garder les liens dans Hublink')
        },
        { id: 'edit', label: t('Modifier…') },
        { id: 'remove', label: t('Retirer') }
      ],
      {
        split: () => onOpenSplit(service.id),
        // Le voisin VISIBLE, pas celui de la liste complète.
        up: () => index > 0 && onReorder(service.id, siblings[index - 1].id),
        down: () => index < total - 1 && onReorder(service.id, siblings[index + 1].id),
        reload: () => onReloadService(service),
        sleep: () => onSleepService(service),
        external: () => window.hublink.openExternal(service.url),
        password: () => window.hublink.services.copyPassword(service.id),
        links: () => onToggleLinkPolicy(service),
        edit: () => onEditService(service),
        remove: () => onRemoveService(service)
      }
    );

  /**
   * Menu de la section d'un compte. Comme pour les services, « Monter » et
   * « Descendre » visent le voisin VISIBLE : un compte sans service n'apparaît
   * pas, viser son index ne bougerait rien à l'écran.
   */
  const accountMenu = (account: Account, index: number, voisins: Account[]) => {
    const replie = estPlie(account.id);
    // Retirer un compte de ce qu'on voit part de la sélection, pas des sections
    // visibles : un compte sans service n'a pas de section, mais reste affiché.
    const affiches = activeAccountIds.length ? activeAccountIds : accounts.map((a) => a.id);
    const reste = affiches.filter((id) => id !== account.id);
    return popup(
      [
        { id: 'fold', label: replie ? t('Déplier') : t('Replier') },
        { type: 'separator' },
        { id: 'up', label: t('Monter'), enabled: index > 0 },
        { id: 'down', label: t('Descendre'), enabled: index < voisins.length - 1 },
        { type: 'separator' },
        { id: 'only', label: t("N'afficher que {nom}", { nom: account.name }) },
        { id: 'hide', label: t('Ne plus afficher {nom}', { nom: account.name }), enabled: reste.length > 0 }
      ],
      {
        fold: () => onToggleAccountCollapsed(account.id, !replie),
        up: () => index > 0 && onReorderAccounts(account.id, voisins[index - 1].id),
        down: () =>
          index < voisins.length - 1 && onReorderAccounts(account.id, voisins[index + 1].id),
        only: () => onFilterAccount([account.id]),
        hide: () => onFilterAccount(reste)
      }
    );
  };

  const titleOf = (service: Service, asleep: boolean) => {
    if (masque(service.accountId)) return t('Compte masqué');
    const account = accountById.get(service.accountId);
    const parts = [service.name, account ? account.name : null, hostOf(service.url)];
    if (asleep) parts.push('en veille');
    return parts.filter(Boolean).join(' — ');
  };

  /** Une ligne de service dans le panneau déployé. */
  // Les lignes sont des fonctions appelées, pas des composants (`<ServiceRow />`) :
  // déclarées ici, elles changeraient de type à chaque rendu, et React
  // remonterait tout le panneau à chaque fois. Une bascule en fait plusieurs :
  // logos rechargés et surlignage repeint, la sélection clignotait.
  const ServiceRow = ({
    service,
    index,
    siblings
  }: {
    service: Service;
    index: number;
    siblings: Service[];
  }) => {
    const active = service.id === activeServiceId;
    // Affiché de l'autre côté de l'écran partagé : visible, mais sans la main.
    const aCote = service.id === serviceACote;
    const asleep = sleeping.includes(service.id);
    const account = accountById.get(service.accountId);
    return (
      <li
        ref={flip(service.id)}
        onDragOver={(e) => {
          if (!dragging || dragging === service.id) return;
          // Réordonner ne change pas de compte : on refuse le dépôt entre groupes.
          const source = services.find((s) => s.id === dragging);
          if (source && source.accountId !== service.accountId) return;
          e.preventDefault();
          setDropTarget(service.id);
        }}
        onDragLeave={() => setDropTarget((prev) => (prev === service.id ? null : prev))}
        onDrop={(e) => {
          e.preventDefault();
          if (dragging && dragging !== service.id) onReorder(dragging, service.id);
          setDragging(null);
          setDropTarget(null);
        }}
        className={cn(
          'rounded-md transition-[box-shadow,opacity] duration-150',
          dropTarget === service.id && 'ring-2 ring-ring/60',
          dragging === service.id && 'opacity-40'
        )}
      >
        <button
          type="button"
          draggable
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', service.id);
            setDragging(service.id);
          }}
          onDragEnd={() => {
            setDragging(null);
            setDropTarget(null);
          }}
          onClick={(e) => (e.ctrlKey || e.metaKey ? onOpenSplit(service.id) : onSelectService(service.id))}
          onContextMenu={(e) => {
            e.preventDefault();
            serviceMenu(service, index, siblings.length, siblings);
          }}
          title={apercus ? undefined : titleOf(service, asleep)}
          data-apercu={service.id}
          aria-current={active}
          className={cn(
            'group/ligne flex w-full cursor-grab items-center gap-2.5 rounded-md py-1.5 pr-2 pl-2 text-left transition-[background-color,color] duration-150 active:cursor-grabbing',
            active
              ? 'bg-shell-active text-shell-foreground'
              : aCote
                ? 'bg-shell-hover text-shell-foreground'
                : 'text-shell-muted hover:bg-shell-hover hover:text-shell-foreground'
          )}
        >
          {/* Le repère du compte n'existe que sur la ligne active. Au survol
              d'une autre, il s'esquisse dans la couleur du client : on voit à
              qui appartient un service avant même de le sélectionner. */}
          <span
            className={cn(
              'w-0.5 shrink-0 rounded-full transition-[height,opacity] duration-200',
              active
                ? 'h-5 opacity-100'
                : aCote
                  ? 'h-5 opacity-40'
                  : 'h-2 opacity-0 group-hover/ligne:h-4 group-hover/ligne:opacity-60'
            )}
            style={{ backgroundColor: account ? repereLisible(account.color, isDark) : 'transparent' }}
            aria-hidden
          />
          <ServiceIcon service={service} className="size-5" textClassName="text-[9px]" isDark={isDark} />
          <span className={cn('min-w-0 flex-1 truncate text-[13px]', masque(service.accountId) && FLOU)}>
            {service.name}
          </span>
          {asleep && <Moon className="size-3 shrink-0 text-shell-muted" aria-hidden />}
          <Badge count={service.badge} />
        </button>
      </li>
    );
  };

  // --- navigateur neutre ----------------------------------------------------

  /**
   * Le commutateur de mode se place TOUJOURS juste au-dessus des paramètres,
   * la discrétion au-dessus de lui. Le pied de page est ancré en bas et la
   * discrétion disparaît en mode navigateur — aucun compte à masquer : la
   * mettre en dessous ferait descendre le commutateur d'une ligne au moment
   * même où on le regarde basculer.
   */
  const BrowserToggle = () =>
    avecNavigateur ? <ModeSwitch browserMode={browserMode} onToggle={onToggleBrowser} collapsed={collapsed} /> : null;

  /**
   * Les extensions du client affiché. Le panneau vit dans le calque : déplié
   * ici, il passerait sous la page dès qu'il déborde du panneau latéral.
   */
  const ExtensionsButton = () => (
    <Button
      variant="ghost"
      size={collapsed ? 'icon-sm' : 'sm'}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        window.hublink.panels.toggle('extensions', { x: r.x, y: r.y, width: r.width, height: r.height });
      }}
      title={t('Extensions')}
      aria-label={t('Extensions')}
      className={cn(
        'text-shell-muted hover:bg-shell-hover hover:text-shell-foreground',
        !collapsed && 'w-full justify-start gap-2'
      )}
    >
      <Puzzle /> {!collapsed && t('Extensions')}
    </Button>
  );

  /** Bascule du mode discrétion, jumelle de celle du mode navigateur. */
  const DiscreetToggle = () =>
    !avecDiscretion ? null : collapsed ? (
      <button
        type="button"
        disabled={browserMode}
        onClick={() => changerDiscret(!discret)}
        title={
          browserMode
            ? t("Le navigateur n'affiche aucun compte : rien à masquer")
            : discret
              ? t('Réafficher les autres comptes')
              : t('Masquer les autres comptes')
        }
        aria-label={t('Mode discrétion')}
        aria-pressed={discret}
        className="flex flex-col items-center gap-1 rounded-lg px-1 py-1.5 transition-colors hover:bg-shell-hover disabled:pointer-events-none disabled:opacity-40"
      >
        <EyeOff
          className={cn('size-[18px]', discret ? 'text-shell-foreground' : 'text-shell-muted')}
          aria-hidden
        />
        <Switch checked={discret} className="pointer-events-none scale-75" tabIndex={-1} aria-hidden />
      </button>
    ) : (
      <button
        type="button"
        disabled={browserMode}
        onClick={() => changerDiscret(!discret)}
        aria-pressed={discret}
        title={
          browserMode
            ? t("Le navigateur n'affiche aucun compte : il n'y a rien à masquer")
            : t("Masque le nom et le logo des autres comptes, le temps d'un partage d'écran")
        }
        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors hover:bg-shell-hover disabled:pointer-events-none disabled:opacity-40"
      >
        <EyeOff
          className={cn('size-4 shrink-0', discret ? 'text-shell-foreground' : 'text-shell-muted')}
          aria-hidden
        />
        <span className={cn('flex-1 text-left', discret ? 'text-shell-foreground' : 'text-shell-muted')}>
          {t('Mode discrétion')}
        </span>
        <Switch checked={discret} className="pointer-events-none" tabIndex={-1} aria-hidden />
      </button>
    );

  if (browserMode) {
    // Onglets et favoris n'ont en commun que leur icône : c'est tout ce que
    // le composant demande.
    const TabIcon = ({ tab, className }: { tab: { favicon: string | null }; className?: string }) =>
      tab.favicon ? (
        <img src={tab.favicon} alt="" className={cn('shrink-0 rounded-sm', className)} />
      ) : (
        <Compass className={cn('shrink-0 text-shell-muted', className)} aria-hidden />
      );

    /** Un onglet endormi se recharge au clic : on le signale plutôt que de
        laisser croire à un rechargement inexpliqué. */
    const label = (tab: Tab) => tab.title || hostOf(tab.url);

    return (
      <aside data-panneau
        {...survol}
        className={cn(
          'flex shrink-0 flex-col border-r border-shell-border bg-shell',
          collapsed ? 'w-14' : 'w-[248px]'
        )}
      >
        {/* Le mode navigateur n'a pas de carrousel de comptes : la liste
            démarrait 40 px plus haut qu'en Hub et remontait d'un bond au
            changement de mode, pendant qu'elle apparaissait. On occupe la même
            hauteur, avec ce qu'il y a à dire ici : cette session n'appartient
            à aucun client. */}
        {!collapsed && (
          <div className="p-2 pb-0">
            <div className="flex h-8 items-center justify-center gap-1.5 rounded-full bg-shell-hover px-2.5">
              <Compass className="size-3.5 shrink-0 text-shell-muted" aria-hidden />
              <span className="truncate text-[12px] font-medium text-shell-muted">{t('Session neutre')}</span>
            </div>
          </div>
        )}

        <div
          data-glissiere
          className={cn(
            'relative isolate flex flex-1 animate-in flex-col overflow-y-auto fade-in duration-200 ease-out motion-reduce:animate-none',
            collapsed ? 'items-center gap-1 py-2' : 'gap-0.5 p-2'
          )}
        >
          {favorites.length > 0 && (
            <>
              {!collapsed && (
                <p className="px-2 pt-1 pb-1 text-[11px] font-medium tracking-wide text-shell-muted uppercase">
                  {t('Favoris')}
                </p>
              )}
              {favorites.map((favori) =>
                collapsed ? (
                  <button
                    key={favori.id}
                    type="button"
                    onClick={() => onOpenFavorite(favori.id)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      onRemoveFavorite(favori.id);
                    }}
                    title={favori.title || hostOf(favori.url)}
                    className="grid size-9 shrink-0 place-items-center rounded-lg transition-colors hover:bg-shell-hover"
                  >
                    {TabIcon({ tab: favori, className: 'size-[18px]' })}
                  </button>
                ) : (
                  <div
                    key={favori.id}
                    className="group flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-shell-hover"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenFavorite(favori.id)}
                      title={favori.url}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      {TabIcon({ tab: favori, className: 'size-4' })}
                      <span className="min-w-0 flex-1 truncate text-[13px]">
                        {favori.title || hostOf(favori.url)}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveFavorite(favori.id)}
                      title={t('Retirer des favoris')}
                      aria-label={t('Retirer {nom} des favoris', { nom: favori.title || hostOf(favori.url) })}
                      className="shrink-0 rounded p-0.5 text-shell-muted opacity-0 transition-opacity group-hover:opacity-100 hover:text-shell-foreground focus-visible:opacity-100"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                )
              )}
              <Separator className={cn('my-1.5 bg-shell-border', collapsed && 'mx-auto w-7')} />
            </>
          )}

          {tabs.map((tab) => {
            const active = tab.id === activeTabId;
            const asleep = sleeping.includes(tab.id);
            return collapsed ? (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                onAuxClick={(e) => e.button === 1 && onCloseTab(tab.id)}
                title={apercus ? undefined : asleep ? t('{nom} — en veille', { nom: label(tab) }) : label(tab)}
                data-apercu={tab.id}
                aria-current={active}
                className={cn(
                  'grid size-9 shrink-0 place-items-center rounded-lg transition-colors',
                  active ? 'bg-shell-active' : 'hover:bg-shell-hover'
                )}
              >
                {TabIcon({ tab: tab, className: cn('size-[18px]', asleep && 'opacity-60') })}
              </button>
            ) : (
              <div
                key={tab.id}
                data-apercu={tab.id}
                className={cn(
                  'group flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors',
                  active ? 'bg-shell-active' : 'hover:bg-shell-hover'
                )}
              >
                <button
                  type="button"
                  onClick={() => onSelectTab(tab.id)}
                  onAuxClick={(e) => e.button === 1 && onCloseTab(tab.id)}
                  title={apercus ? undefined : label(tab)}
                  aria-current={active}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  {TabIcon({ tab: tab, className: cn('size-4', asleep && 'opacity-60') })}
                  <span className="min-w-0 flex-1 truncate text-[13px]">{label(tab)}</span>
                  {asleep && <Moon className="size-3 shrink-0 text-shell-muted" aria-hidden />}
                </button>
                <button
                  type="button"
                  onClick={() => onCloseTab(tab.id)}
                  title={t("Fermer l'onglet")}
                  aria-label={t('Fermer {nom}', { nom: label(tab) })}
                  className="shrink-0 rounded p-0.5 text-shell-muted opacity-0 transition-opacity group-hover:opacity-100 hover:text-shell-foreground focus-visible:opacity-100"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            );
          })}

          <Button
            variant="ghost"
            size={collapsed ? 'icon-sm' : 'sm'}
            onClick={onAddTab}
            title={t('Nouvel onglet')}
            aria-label={t('Nouvel onglet')}
            className={cn(
              'mt-1 shrink-0 text-shell-muted hover:bg-shell-hover hover:text-shell-foreground',
              !collapsed && 'w-full justify-start gap-2'
            )}
          >
            <Plus /> {!collapsed && t('Nouvel onglet')}
          </Button>
        </div>

        <Separator className={cn('bg-shell-border', collapsed && 'mx-auto w-7')} />
        <footer className={cn('flex flex-col', collapsed ? 'items-center gap-1 py-2' : 'gap-0.5 p-2')}>
          {DiscreetToggle()}
          {BrowserToggle()}
          {update && <UpdateBadge update={update} collapsed />}
          {ExtensionsButton()}
          <Button
            variant="ghost"
            size={collapsed ? 'icon-sm' : 'sm'}
            onClick={() => onOpenSettings()}
            title={t('Paramètres')}
            aria-label={t('Paramètres')}
            className={cn(
              'text-shell-muted hover:bg-shell-hover hover:text-shell-foreground',
              !collapsed && 'w-full justify-start gap-2'
            )}
          >
            <Settings /> {!collapsed && t('Paramètres')}
          </Button>
        </footer>
      </aside>
    );
  }

  // --- rail : icônes seules -------------------------------------------------

  if (collapsed) {
    /** Une icône de service dans le rail. */
    const RailService = ({ service, siblings }: { service: Service; siblings: Service[] }) => {
      const active = service.id === activeServiceId;
      const asleep = sleeping.includes(service.id);
      const account = accountById.get(service.accountId);
      return (
        <button
          type="button"
          ref={flip(service.id)}
          onClick={(e) => (e.ctrlKey || e.metaKey ? onOpenSplit(service.id) : onSelectService(service.id))}
          onContextMenu={(e) => {
            e.preventDefault();
            serviceMenu(service, siblings.indexOf(service), siblings.length, siblings);
          }}
          title={apercus ? undefined : titleOf(service, asleep)}
          data-apercu={service.id}
          aria-label={service.name}
          aria-current={active}
          className={cn(
            'relative grid size-9 shrink-0 place-items-center rounded-lg transition-[background-color,transform] duration-150 hover:scale-105 active:scale-95 motion-reduce:hover:scale-100',
            active ? 'bg-shell-active' : 'hover:bg-shell-hover'
          )}
        >
          <span
            className="absolute top-1/2 -left-2 h-5 w-[3px] -translate-y-1/2 rounded-full"
            style={{ backgroundColor: active && account ? repereLisible(account.color, isDark) : 'transparent' }}
            aria-hidden
          />
          <ServiceIcon
            service={service}
            className={cn('size-[18px]', !active && 'opacity-80', asleep && 'opacity-60')}
            textClassName="text-[9px]"
            isDark={isDark}
          />
          <Badge count={service.badge} className="absolute -top-0.5 -right-0.5 ring-2 ring-shell" />
        </button>
      );
    };

    return (
      <aside data-panneau {...survol} className="flex w-14 shrink-0 flex-col border-r border-shell-border bg-shell">
        <AccountSwitch
          accounts={accounts}
          activeAccountIds={activeAccountIds}
          views={views}
          unreadByAccount={unreadByAccount}
          collapsed
          onSelect={onFilterAccount}
          discreet={discreet}
          onManage={onManageAccounts}
        />
        <Separator className="mx-auto w-7 bg-shell-border" />

        <div data-glissiere className="relative isolate flex flex-1 flex-col items-center gap-1 overflow-y-auto py-2">
          {/* En vue « Tous », le logo du compte coiffe ses services sans les
              remplacer : on garde l'accès direct à chaque webapp, et le logo
              reste cliquable pour entrer dans le compte. */}
          {groups
            ? groups.map(({ account, items }, index) => (
                <React.Fragment key={account.id}>
                  {index > 0 && <Separator className="my-1 w-7 bg-shell-border" />}
                  <button
                    type="button"
                    onClick={() => onFilterAccount([account.id])}
                    title={
                      masque(account.id)
                        ? t('Compte masqué')
                        : t("{nom} — n'afficher que ce compte", { nom: account.name })
                    }
                    aria-label={masque(account.id) ? t('Compte masqué') : account.name}
                    className="relative grid size-6 shrink-0 place-items-center rounded-md transition-opacity hover:opacity-100"
                  >
                    <AccountAvatar
                      account={account}
                      className={cn('size-[18px] rounded opacity-70', masque(account.id) && FLOU)}
                      textClassName="text-[8px]"
                    />
                  </button>
                  {items.map((service) => (
                    <React.Fragment key={service.id}>{RailService({ service, siblings: items })}</React.Fragment>
                  ))}
                </React.Fragment>
              ))
            : services.map((service) => (
                <React.Fragment key={service.id}>{RailService({ service, siblings: services })}</React.Fragment>
              ))}

          <Button
            variant="ghost"
            size="icon-sm"
            onClick={onAddService}
            title={t('Ajouter un service')}
            aria-label={t('Ajouter un service')}
            className="mt-1 shrink-0 text-shell-muted hover:bg-shell-hover hover:text-shell-foreground"
          >
            <Plus />
          </Button>
        </div>

        <Separator className="bg-shell-border" />
        <footer className="flex flex-col items-center gap-1 py-2">
          {DiscreetToggle()}
          {BrowserToggle()}
          {update && <UpdateBadge update={update} collapsed={collapsed} />}
          {ExtensionsButton()}
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onOpenSettings()}
            title={t('Paramètres')}
            aria-label={t('Paramètres')}
            className="text-shell-muted hover:bg-shell-hover hover:text-shell-foreground"
          >
            <Settings />
          </Button>
        </footer>
      </aside>
    );
  }

  // --- panneau complet ------------------------------------------------------

  return (
    <aside data-panneau {...survol} className="flex w-[248px] shrink-0 flex-col border-r border-shell-border bg-shell">
      {accounts.length > 0 && (
        <div className="p-2 pb-0">
          <AccountSwitch
            accounts={accounts}
            activeAccountIds={activeAccountIds}
            views={views}
            unreadByAccount={unreadByAccount}
            collapsed={false}
            onSelect={onFilterAccount}
            discreet={discreet}
            onManage={onManageAccounts}
          />
        </div>
      )}

      {/* La clé change avec le filtre : passer d'un client à « Tous » remonte
          une liste entièrement différente, qui gagne à apparaître plutôt qu'à
          se substituer d'un coup. */}
      <div
        key={activeAccountIds.join(',') || 'tous'}
        data-glissiere
        className="relative isolate flex-1 animate-in fade-in overflow-y-auto p-2 duration-200 ease-out motion-reduce:animate-none"
      >
        {groups
          ? groups.map(({ account, items }, rang) => {
              const replie = estPlie(account.id);
              const voisins = groups.map((g) => g.account);
              return (
                <section key={account.id} ref={flip(`compte:${account.id}`)} className="mb-3">
                  {/* En-tête glissable : c'est par lui qu'on réordonne les
                      clients. Toute la ligne plie la section : le nom filtrait
                      autrefois, et on croyait replier un client en se
                      retrouvant seul avec lui. Le filtre reste au menu
                      contextuel et au sélecteur de comptes. */}
                  <div
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', account.id);
                      setDragAccount(account.id);
                    }}
                    onDragEnd={() => {
                      setDragAccount(null);
                      setDropAccount(null);
                    }}
                    onDragOver={(e) => {
                      if (!dragAccount || dragAccount === account.id) return;
                      e.preventDefault();
                      setDropAccount(account.id);
                    }}
                    onDragLeave={() =>
                      setDropAccount((prev) => (prev === account.id ? null : prev))
                    }
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragAccount && dragAccount !== account.id) {
                        onReorderAccounts(dragAccount, account.id);
                      }
                      setDragAccount(null);
                      setDropAccount(null);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      accountMenu(account, rang, voisins);
                    }}
                    className={cn(
                      'mb-1 flex cursor-grab items-center gap-1 rounded-md pr-2 transition-[background-color,opacity,box-shadow] duration-150 active:cursor-grabbing',
                      'hover:bg-shell-hover',
                      dropAccount === account.id && 'ring-2 ring-ring/60',
                      dragAccount === account.id && 'opacity-40'
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => onToggleAccountCollapsed(account.id, !replie)}
                      title={
                        masque(account.id)
                          ? replie
                            ? t('Déplier')
                            : t('Replier')
                          : t(replie ? 'Déplier {nom}' : 'Replier {nom}', { nom: account.name })
                      }
                      aria-expanded={!replie}
                      className="group/titre flex min-w-0 flex-1 items-center gap-1 text-left"
                    >
                      <span className="grid size-6 shrink-0 place-items-center rounded text-shell-muted transition-colors group-hover/titre:text-shell-foreground">
                        <ChevronRight
                          className={cn(
                            'size-3.5 transition-transform duration-200 ease-out motion-reduce:transition-none',
                            !replie && 'rotate-90'
                          )}
                          aria-hidden
                        />
                      </span>
                      <span className="flex min-w-0 flex-1 items-center gap-2 py-1">
                        <AccountAvatar
                          account={account}
                          className={cn('size-4 rounded', masque(account.id) && FLOU)}
                          textClassName="text-[7px]"
                        />
                        <h2
                          className={cn(
                            'truncate text-[11px] font-semibold tracking-wide text-shell-muted uppercase',
                            masque(account.id) && FLOU
                          )}
                        >
                          {account.name}
                        </h2>
                      </span>
                    </button>
                    <Badge count={unreadByAccount[account.id] || 0} />
                  </div>
                  {/* `grid-rows` de 1fr à 0fr : la hauteur s'anime sans qu'on
                      ait à la mesurer, ce qu'un max-height fixe imposerait. */}
                  <div
                    className={cn(
                      'grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none',
                      replie ? 'grid-rows-[0fr]' : 'grid-rows-[1fr]'
                    )}
                  >
                    <ul className="flex min-h-0 flex-col gap-0.5 overflow-hidden">
                      {items.map((service, index) => (
                        <React.Fragment key={service.id}>{ServiceRow({ service, index, siblings: items })}</React.Fragment>
                      ))}
                    </ul>
                  </div>
                </section>
              );
            })
          : (
              <ul className="flex flex-col gap-0.5">
                {services.map((service, index) => (
                  <React.Fragment key={service.id}>{ServiceRow({ service, index, siblings: services })}</React.Fragment>
                ))}
              </ul>
            )}

        <Button
          variant="ghost"
          size="sm"
          onClick={onAddService}
          className="mt-1 w-full justify-start gap-2 text-shell-muted hover:bg-shell-hover hover:text-shell-foreground"
        >
          <Plus />{' '}{t('Ajouter un service')}
        </Button>

        {services.length === 0 && (
          <p className="px-2 py-4 text-center text-xs leading-relaxed text-shell-muted/70">
            {seul
              ? t('Aucun service pour ce compte.')
              : activeAccountIds.length
                ? t('Aucun service pour ces comptes.')
                : t("Aucun service pour l'instant.")}
          </p>
        )}
      </div>

      <Separator className="bg-shell-border" />
      <footer className="flex flex-col gap-0.5 p-2">
        {DiscreetToggle()}
        {BrowserToggle()}
        {update && <UpdateBadge update={update} collapsed={false} />}
        {ExtensionsButton()}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onOpenSettings()}
          className="w-full justify-start gap-2 text-shell-muted hover:bg-shell-hover hover:text-shell-foreground"
        >
          <Settings />{' '}{t('Paramètres')}
        </Button>
      </footer>
    </aside>
  );
}

// Le panneau se redessine à chaque changement de badge. Il ne dépend que de
// props stables : on évite les rendus inutiles.
export const Sidebar = React.memo(SidebarImpl);
