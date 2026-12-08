import * as React from 'react';
import { Ban, Camera, Compass, Download, EyeOff, HardDrive, Info, LayoutGrid, Monitor, MonitorPlay, Moon, Pencil, Plus, Puzzle, SlidersHorizontal, Sun, Trash2, TriangleAlert, Upload, Users } from 'lucide-react';
import type { Account, AppState, Fonctions, Language, Service, Theme } from '@/types';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import { AccountAvatar } from '@/components/AccountAvatar';
import { ChoixCouleur } from '@/components/ChoixCouleur';
import { ExtensionsPanel } from '@/components/ExtensionsPanel';
import { AboutPanel } from '@/components/AboutPanel';
import { t } from '@/lib/i18n';
import { TrameLogo } from '@/components/TrameLogo';
import { avecModificateur, nomDesTouches, touchesAffichees } from '@/lib/raccourci';

const isMac = window.hublink.platform === 'darwin';

/**
 * Les raccourcis que l'application tient déjà. Le nôtre est intercepté avant
 * tout le reste, menu compris : le laisser prendre l'un de ceux-là le ferait
 * disparaître sans un mot. Copier, coller et annuler sont ceux des pages.
 */
function raccourcisPris() {
  const mod = isMac ? 'Cmd' : 'Ctrl';
  const lettres = ['A', 'B', 'C', 'F', 'J', 'N', 'R', 'V', 'X', 'Z', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
  return new Set([
    ...lettres.map((l) => `${mod}+${l}`),
    `${mod}+Shift+N`,
    `${mod}+Shift+R`,
    `${mod}+Shift+S`,
    `${mod}+Shift+E`,
    `${mod}+Shift+Z`,
    `${mod}+Alt+I`,
    `${mod}+Equal`,
    `${mod}+Minus`
  ]);
}

function Touches({ touches }: { touches: string }) {
  return (
    <span className="flex items-center gap-1">
      {touchesAffichees(touches, isMac).map((touche, i) => (
        <kbd
          key={i}
          className="min-w-6 rounded border border-border bg-muted px-1.5 py-0.5 text-center font-mono text-[11px] text-foreground"
        >
          {touche}
        </kbd>
      ))}
    </span>
  );
}

/**
 * Le raccourci « revenir au précédent » : on clique, on appuie sur la
 * combinaison voulue. Échap annule. Pendant la saisie, le principal cesse
 * d'intercepter l'ancien raccourci, sans quoi on ne pourrait pas le retaper.
 */
function RaccourciPrecedent({ reglage }: { reglage: { actif: boolean; touches: string } }) {
  const api = window.hublink;
  const [saisie, setSaisie] = React.useState(false);
  const [refus, setRefus] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!saisie) return;
    api.raccourciPrecedent.pause(true);
    const touche = async (e: KeyboardEvent) => {
      // Phase de capture sur la fenêtre : la modale ne doit pas voir Échap,
      // ni la page le raccourci qu'on est en train de choisir.
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
        setRefus(null);
        return setSaisie(false);
      }
      const touches = nomDesTouches(e);
      if (!touches) return;
      if (!avecModificateur(touches)) return setRefus(t('Ajoutez Ctrl, Alt ou Maj : une touche seule servirait à écrire.'));
      if (raccourcisPris().has(touches)) return setRefus(t('Ce raccourci sert déjà dans Hublink ou dans les pages.'));
      setRefus(null);
      setSaisie(false);
      await api.raccourciPrecedent.regler({ actif: reglage.actif, touches });
    };
    window.addEventListener('keydown', touche, true);
    return () => {
      window.removeEventListener('keydown', touche, true);
      api.raccourciPrecedent.pause(false);
    };
  }, [saisie, reglage.actif]);

  return (
    <div className="grid gap-2">
      <div className="flex items-start justify-between gap-4">
        <div className="grid gap-1">
          <h3 className="text-sm font-medium">{t('Revenir au précédent')}</h3>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {t("Un raccourci ramène au service affiché juste avant, et un second appui y retourne : de Gmail à Notion et retour, sans la souris. En mode navigateur, il passe d'un onglet à l'autre.")}
          </p>
        </div>
        <Switch
          checked={reglage.actif}
          onCheckedChange={(actif) => api.raccourciPrecedent.regler({ actif, touches: reglage.touches })}
          aria-label={t('Revenir au précédent')}
          className="mt-0.5 shrink-0"
        />
      </div>
      {reglage.actif && (
        <div className="flex flex-wrap items-center gap-2">
          {saisie ? (
            <span className="rounded-md border border-ring px-2.5 py-1 text-xs text-muted-foreground">
              {t('Appuyez sur la combinaison voulue… (Échap pour annuler)')}
            </span>
          ) : (
            <Touches touches={reglage.touches} />
          )}
          <Button
            variant="outline"
            size="sm"
            className="h-7 px-3 text-xs"
            onClick={() => {
              setRefus(null);
              setSaisie((en) => !en);
            }}
          >
            {saisie ? t('Annuler') : t('Modifier…')}
          </Button>
          {!saisie && reglage.touches !== 'Ctrl+Tab' && (
            <button
              type="button"
              onClick={() => api.raccourciPrecedent.regler({ actif: true, touches: 'Ctrl+Tab' })}
              className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              {t('Revenir à {touches}', { touches: touchesAffichees('Ctrl+Tab', isMac).join(' ') })}
            </button>
          )}
        </div>
      )}
      {refus && <p className="text-xs text-destructive">{refus}</p>}
    </div>
  );
}

/**
 * Où arrivent les vidéos YouTube. Le chemin est montré en entier : c'est
 * précisément ce qu'on vient chercher ici.
 */
function DossierVideos({ choisi }: { choisi: string | null }) {
  const api = window.hublink;
  const [dossier, setDossier] = React.useState('');
  React.useEffect(() => {
    api.videos.dossier().then(setDossier);
  }, [choisi]);

  return (
    <div className="grid gap-2">
      <div className="grid gap-1">
        <h3 className="text-sm font-medium">{t('Vidéos YouTube téléchargées')}</h3>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {choisi
            ? t('Le bouton « Télécharger » paraît sur les pages de vidéo YouTube. Les fichiers arrivent ici.')
            : t('Le bouton « Télécharger » paraît sur les pages de vidéo YouTube. Les fichiers arrivent ici, avec vos autres téléchargements.')}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <span
          className="min-w-0 flex-1 truncate rounded-md border border-border px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground"
          title={dossier}
        >
          {dossier || '…'}
        </span>
        <Button variant="outline" size="sm" onClick={() => api.videos.choisirDossier()}>
          {t('Choisir…')}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => api.videos.ouvrirDossier()}>
          {t('Ouvrir')}
        </Button>
      </div>
      {choisi && (
        <button
          type="button"
          onClick={() => api.videos.dossierParDefaut()}
          className="justify-self-start text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          {t('Revenir au dossier Téléchargements')}
        </button>
      )}
    </div>
  );
}

/**
 * La clé Groq de Trame. On n'affiche jamais la clé elle-même : seulement si
 * elle est là, de quoi la remplacer, et de quoi l'oublier.
 */
function CleTrame() {
  const api = window.hublink;
  const [etat, setEtat] = React.useState<{ cle: boolean; chiffrement: boolean } | null>(null);
  const [saisie, setSaisie] = React.useState('');
  const [modifier, setModifier] = React.useState(false);
  React.useEffect(() => {
    api.trame.cleEtat().then(setEtat);
  }, []);

  const enregistrer = async (valeur: string) => {
    await api.trame.enregistrerCle(valeur);
    setSaisie('');
    setModifier(false);
    setEtat(await api.trame.cleEtat());
  };

  return (
    <div className="grid gap-2">
      <div className="grid gap-1">
        <h3 className="text-sm font-medium">{t('Clé Groq')}</h3>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t("L'assistante lit les services ouverts du client affiché et répond avec Groq, une IA gratuite. Les pages ne partent chez Groq qu'au moment où vous posez une question. Clé à créer sur")}{' '}
          <button
            type="button"
            onClick={() => api.openExternal('https://console.groq.com/keys')}
            className="underline underline-offset-2 hover:text-foreground"
          >
            console.groq.com/keys
          </button>
          .
        </p>
      </div>
      {etat && !etat.chiffrement ? (
        <p className="text-xs text-muted-foreground">
          {t('Le trousseau du système est indisponible : la clé ne peut pas être gardée.')}
        </p>
      ) : etat?.cle && !modifier ? (
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 rounded-md border border-border px-2.5 py-1.5 font-mono text-[11px] text-muted-foreground">
            gsk_••••••••••••
          </span>
          <Button variant="outline" size="sm" onClick={() => setModifier(true)}>
            {t('Remplacer')}
          </Button>
          <Button variant="ghost" size="sm" onClick={() => enregistrer('')}>
            {t('Oublier')}
          </Button>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (saisie.trim()) enregistrer(saisie.trim());
          }}
          className="flex items-center gap-2"
        >
          <input
            type="password"
            value={saisie}
            onChange={(e) => setSaisie(e.target.value)}
            placeholder="gsk_…"
            className="min-w-0 flex-1 rounded-md border border-border bg-transparent px-2.5 py-1.5 font-mono text-[11px] outline-none focus:border-ring"
          />
          <Button type="submit" size="sm" disabled={!saisie.trim()}>
            {t('Enregistrer')}
          </Button>
        </form>
      )}
    </div>
  );
}

const SLEEP_CHOICES = [0, 5, 10, 15, 20, 30, 45, 60, 120];

// Chaque langue s'écrit dans sa propre langue : c'est ainsi qu'on la retrouve.
const LANGUES: { value: Language; label: string }[] = [
  { value: 'system', label: 'Système' },
  { value: 'fr', label: 'Français' },
  { value: 'en', label: 'English' }
];

const THEMES: { value: Theme; label: string; icon: typeof Sun }[] = [
  { value: 'system', label: 'Système', icon: Monitor },
  { value: 'light', label: 'Clair', icon: Sun },
  { value: 'dark', label: 'Sombre', icon: Moon }
];

type Props = {
  open: boolean;
  /** Onglet ouvert : le pied de panneau amène directement à la bonne section. */
  tab: string;
  onTabChange: (tab: string) => void;
  state: AppState;
  account: Account | null;
  services: Service[];
  onOpenChange: (open: boolean) => void;
  onCreateAccount: () => void;
  onEditAccount: (account: Account) => void;
  onDeleteAccount: (account: Account) => void;
  onSetTheme: (theme: Theme) => void;
  onSetSleepDelay: (minutes: number) => void;
};

/**
 * La teinte du mode navigateur, avec le même choix que celle d'un compte. Le
 * curseur en émet une par pas, et chacune fait enregistrer la configuration et
 * recharger les pages d'accueil : on n'envoie que la dernière, après une pause.
 */
function TeinteNavigateur({ valeur }: { valeur: string | null }) {
  const [locale, setLocale] = React.useState(valeur);
  const envoi = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const enAttente = React.useRef<{ couleur: string | null } | null>(null);
  React.useEffect(() => setLocale(valeur), [valeur]);

  const envoyer = () => {
    clearTimeout(envoi.current);
    if (enAttente.current) window.hublink.setAccent(enAttente.current.couleur);
    enAttente.current = null;
  };
  // Fermer les réglages juste après un geste ne doit pas perdre le dernier choix.
  React.useEffect(() => envoyer, []);

  const choisir = (couleur: string | null) => {
    setLocale(couleur);
    enAttente.current = { couleur };
    clearTimeout(envoi.current);
    envoi.current = setTimeout(envoyer, 200);
  };

  return (
    <ChoixCouleur
      valeur={locale}
      onChange={choisir}
      avant={
        <button
          type="button"
          onClick={() => choisir(null)}
          title={t('Neutre')}
          aria-label={t('Neutre')}
          aria-pressed={locale === null}
          className={cn(
            'grid size-7 shrink-0 place-items-center rounded-full border transition-transform',
            locale === null
              ? 'scale-110 ring-2 ring-ring ring-offset-2 ring-offset-background'
              : 'border-border hover:scale-105'
          )}
        >
          <Ban className="size-3.5 text-muted-foreground" />
        </button>
      }
    />
  );
}

/** Une ligne de réglage : ce qu'il fait à gauche, l'interrupteur à droite. */
function Interrupteur({
  titre,
  description,
  checked,
  onChange,
  icone
}: {
  titre: string;
  description: string;
  checked: boolean;
  onChange: (on: boolean) => void;
  icone?: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      {icone && (
        <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-border text-muted-foreground [&_svg]:size-4">
          {icone}
        </span>
      )}
      <div className="grid flex-1 gap-1">
        <h3 className="text-sm font-medium">{titre}</h3>
        <p className="text-xs leading-relaxed text-muted-foreground">{description}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={titre} className="mt-0.5 shrink-0" />
    </div>
  );
}

/** Un groupe de réglages sous un intitulé discret, dans une carte. */
function Groupe({ titre, children }: { titre?: string; children: React.ReactNode }) {
  return (
    <section className="grid gap-2">
      {titre && <h3 className="px-1 text-xs font-medium text-muted-foreground">{titre}</h3>}
      <div className="grid gap-4 rounded-xl border border-border p-4 [&>hr]:-mx-4">{children}</div>
    </section>
  );
}

const Trait = () => <hr className="border-border" />;

/**
 * Le rappel d'une fonction retirée, en tête de ses réglages : ils restent
 * modifiables, mais rien ne s'en sert tant qu'elle n'est pas réaffichée.
 */
function FonctionRetiree({ nom, onReafficher }: { nom: string; onReafficher: () => void }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-dashed border-border p-3 text-xs text-muted-foreground">
      <span className="flex-1">{t('{nom} est retiré de l’interface. Ces réglages attendent son retour.', { nom })}</span>
      <Button variant="outline" size="sm" className="h-7 px-3 text-xs" onClick={onReafficher}>
        {t('Réafficher')}
      </Button>
    </div>
  );
}

type Section = { id: string; label: string; icone: React.ReactNode };

export function SettingsDialog({
  open,
  tab,
  onTabChange,
  state,
  account,
  services,
  onOpenChange,
  onCreateAccount,
  onEditAccount,
  onDeleteAccount,
  onSetTheme,
  onSetSleepDelay
}: Props) {
  const api = window.hublink;
  const { fonctions } = state;
  const regler = (cle: keyof Fonctions) => (on: boolean) => api.setFonction(cle, on);

  // Rangées du plus courant au plus rare. Les traductions sont faites ici,
  // jamais au chargement du module : la langue peut changer en cours de route.
  const sections: Section[] = [
    { id: 'general', label: t('Général'), icone: <SlidersHorizontal /> },
    { id: 'comptes', label: t('Comptes'), icone: <Users /> },
    { id: 'fonctions', label: t('Fonctions'), icone: <LayoutGrid /> },
    { id: 'navigateur', label: t('Mode navigateur'), icone: <Compass /> },
    { id: 'youtube', label: 'YouTube', icone: <MonitorPlay /> },
    { id: 'trame', label: 'Trame', icone: <TrameLogo className="size-4" /> },
    { id: 'systeme', label: t('Mémoire et sauvegarde'), icone: <HardDrive /> },
    { id: 'extensions', label: t('Extensions'), icone: <Puzzle /> },
    { id: 'apropos', label: t('À propos'), icone: <Info /> }
  ];
  const courante = sections.find((x) => x.id === tab) ?? sections[0];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Hauteur figée : sans elle, la fenêtre bondissait à chaque changement
          de section, le contenu n'ayant pas la même longueur. Seule la zone de
          contenu défile. */}
      <DialogContent className="flex h-[min(640px,88vh)] gap-0 overflow-hidden p-0 sm:max-w-4xl">
        <nav aria-label={t('Paramètres')} className="flex w-56 shrink-0 flex-col gap-0.5 border-r border-border bg-muted/40 p-3">
          <DialogTitle className="px-2 pt-1 pb-3 text-base">{t('Paramètres')}</DialogTitle>
          <DialogDescription className="sr-only">{t("Comptes, extensions et comportement de l'application.")}</DialogDescription>
          {sections.map((x) => (
            <button
              key={x.id}
              type="button"
              onClick={() => onTabChange(x.id)}
              aria-current={x.id === courante.id ? 'page' : undefined}
              className={cn(
                'flex items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 [&_svg]:size-4 [&_svg]:shrink-0',
                x.id === courante.id
                  ? 'bg-background font-medium text-foreground shadow-xs'
                  : 'text-muted-foreground hover:bg-background/60 hover:text-foreground'
              )}
            >
              {x.icone}
              {x.label}
            </button>
          ))}
        </nav>

        <div className="flex min-w-0 flex-1 flex-col">
          <DialogHeader className="px-7 pt-6 pb-4">
            <h2 className="text-lg font-semibold">{courante.label}</h2>
          </DialogHeader>

          <div key={courante.id} className="grid min-h-0 flex-1 content-start gap-6 overflow-y-auto px-7 pb-7">
            {courante.id === 'general' && (
              <>
                <Groupe titre={t('Langue')}>
                  <div className="grid gap-2">
                    <div className="flex gap-2">
                      {LANGUES.map(({ value, label }) => (
                        <Button
                          key={value}
                          variant={state.language === value ? 'default' : 'outline'}
                          size="sm"
                          aria-pressed={state.language === value}
                          onClick={() => api.setLanguage(value)}
                        >
                          {value === 'system' ? t(label) : label}
                        </Button>
                      ))}
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {t("« Système » suit la langue de l'ordinateur, et passe en anglais si ce n'est pas le français.")}
                    </p>
                  </div>
                </Groupe>

                <Groupe titre={t('Apparence')}>
                  <div className="grid gap-2">
                    <h3 className="text-sm font-medium">{t('Thème')}</h3>
                    <div className="flex gap-2">
                      {THEMES.map(({ value, label, icon: Icon }) => (
                        <Button
                          key={value}
                          variant={state.theme === value ? 'default' : 'outline'}
                          size="sm"
                          className="gap-2"
                          aria-pressed={state.theme === value}
                          onClick={() => onSetTheme(value)}
                        >
                          <Icon /> {t(label)}
                        </Button>
                      ))}
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {t("« Système » suit le réglage de macOS ou de Windows. La couleur du compte filtré teinte légèrement l'interface, dans les deux thèmes.")}
                    </p>
                  </div>
                  <Trait />
                  <Interrupteur
                    titre={t('Couleur de la page')}
                    description={t('Le cadre autour du panneau et de la page prend la couleur du service affiché. Coupé, il garde le thème choisi.')}
                    checked={state.cadreCouleur}
                    onChange={(on) => api.cadre.regler(on)}
                  />
                </Groupe>
              </>
            )}

            {courante.id === 'comptes' && (
              <section className="grid gap-3">
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {t("Un compte = une session isolée. Les services qui le partagent restent connectés ensemble — un seul login SSO pour la messagerie, l'intranet et les outils d'un même client. Sa couleur teinte l'interface quand on filtre dessus.")}
                </p>
                <ul className="flex flex-col gap-2">
                  {state.accounts.map((item) => {
                    const attached = state.services.filter((s) => s.accountId === item.id).length;
                    return (
                      <li key={item.id} className="flex items-center gap-3 rounded-lg border border-border p-3">
                        <AccountAvatar account={item} className="size-9 rounded-lg" textClassName="text-sm" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-medium">{item.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {attached === 0 ? t('Aucun service') : t(attached > 1 ? '{n} services' : '{n} service', { n: attached })}
                          </p>
                        </div>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={t('Modifier {nom}', { nom: item.name })}
                          onClick={() => onEditAccount(item)}
                        >
                          <Pencil />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={t('Supprimer {nom}', { nom: item.name })}
                          disabled={state.accounts.length <= 1}
                          onClick={() => onDeleteAccount(item)}
                        >
                          <Trash2 />
                        </Button>
                      </li>
                    );
                  })}
                </ul>
                <Button variant="outline" className="w-full gap-2" onClick={onCreateAccount}>
                  <Plus />{' '}{t('Nouveau compte')}
                </Button>
              </section>
            )}

            {courante.id === 'fonctions' && (
              <>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {t("Retirez ce dont vous ne vous servez pas : le bouton disparaît, son raccourci et son menu avec. Rien n'est perdu, il suffit de le réafficher.")}
                </p>
                <Groupe titre={t("Dans l'interface")}>
                  <Interrupteur
                    icone={<EyeOff />}
                    titre={t('Mode discrétion')}
                    description={t('Une bascule en bas du panneau masque les autres comptes, le temps d’un partage d’écran.')}
                    checked={fonctions.discretion}
                    onChange={regler('discretion')}
                  />
                  <Trait />
                  <Interrupteur
                    icone={<Compass />}
                    titre={t('Mode navigateur')}
                    description={t('Une bascule en bas du panneau remplace les services par des onglets, hors de tout compte.')}
                    checked={fonctions.navigateur}
                    onChange={regler('navigateur')}
                  />
                  <Trait />
                  <Interrupteur
                    icone={<TrameLogo />}
                    titre="Trame"
                    description={t("L'assistante de la barre du haut, qui résume ce qui se passe dans un client.")}
                    checked={fonctions.trame}
                    onChange={regler('trame')}
                  />
                  <Trait />
                  <Interrupteur
                    icone={<Camera />}
                    titre={t("Capture d'écran")}
                    description={t('Le bouton de la barre du haut qui enregistre ou copie la page, entière ou visible.')}
                    checked={fonctions.capture}
                    onChange={regler('capture')}
                  />
                </Groupe>
                <Groupe titre={t('Navigation')}>
                  <RaccourciPrecedent reglage={state.raccourciPrecedent} />
                  <Trait />
                  <Interrupteur
                    titre={t('Aperçu au survol')}
                    description={t("Survoler un service ou un onglet du panneau montre sa page dans une vignette, telle que vous l'avez laissée. Coupé, Hublink ne garde plus d'image de vos pages.")}
                    checked={state.apercus}
                    onChange={(on) => api.apercu.regler(on)}
                  />
                </Groupe>
              </>
            )}

            {courante.id === 'navigateur' && (
              <>
                {!fonctions.navigateur && (
                  <FonctionRetiree nom={t('Le mode navigateur')} onReafficher={() => regler('navigateur')(true)} />
                )}
                <Groupe>
                  <div className="grid gap-2">
                    <h3 className="text-sm font-medium">{t('Teinte du mode navigateur')}</h3>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {t("Le mode navigateur n'appartient à aucun compte : il n'a donc pas de couleur d'où se teinter. Choisissez la sienne, ou laissez-le neutre.")}
                    </p>
                    <TeinteNavigateur valeur={state.accentColor} />
                  </div>
                  <Trait />
                  <Interrupteur
                    titre={t('Bloquer les publicités')}
                    description={t('En mode navigateur uniquement. Les requêtes vers les régies publicitaires et les traceurs connus ne partent pas. Vos comptes et leurs services ne sont pas concernés.')}
                    checked={state.blockAds}
                    onChange={(on) => api.browser.setBlockAds(on)}
                  />
                </Groupe>
              </>
            )}

            {courante.id === 'youtube' && (
              <>
                <Groupe titre={t('Lecture')}>
                  <Interrupteur
                    titre={t('Passer les sponsors sur YouTube')}
                    description={t("Les passages sponsorisés sont sautés tout seuls, dans toutes vos pages YouTube. Un message permet d'y revenir. Les passages sont signalés par les utilisateurs de SponsorBlock, qui ne reçoit pas le nom de la vidéo regardée.")}
                    checked={state.skipSponsors}
                    onChange={(on) => api.setSkipSponsors(on)}
                  />
                  <Trait />
                  <Interrupteur
                    titre={t('Ambiance sur YouTube')}
                    description={t('Pendant la lecture, les couleurs de la vidéo débordent derrière toute la page, floutées.')}
                    checked={state.ambiance}
                    onChange={(on) => api.setAmbiance(on)}
                  />
                </Groupe>
                <Groupe titre={t('Téléchargement')}>
                  <DossierVideos choisi={state.dossierVideos} />
                </Groupe>
              </>
            )}

            {courante.id === 'trame' && (
              <>
                {!fonctions.trame && <FonctionRetiree nom="Trame" onReafficher={() => regler('trame')(true)} />}
                <Groupe>
                  <CleTrame />
                </Groupe>
              </>
            )}

            {courante.id === 'systeme' && (
              <>
                <Groupe titre={t('Mise en veille des services inactifs')}>
                  <div className="grid gap-3">
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {t('Chaque service ouvert est un processus complet, autour de 110 Mo. Les libérer quand on ne les consulte plus évite de faire ramer la machine ; ils se rechargent au clic, sans déconnexion.')}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {SLEEP_CHOICES.map((minutes) => (
                        <Button
                          key={minutes}
                          variant={state.sleepAfterMinutes === minutes ? 'default' : 'outline'}
                          size="sm"
                          className="h-7 px-3 text-xs"
                          aria-pressed={state.sleepAfterMinutes === minutes}
                          onClick={() => onSetSleepDelay(minutes)}
                        >
                          {minutes === 0 ? t('Jamais') : `${minutes} min`}
                        </Button>
                      ))}
                    </div>
                    {state.sleepAfterMinutes === 0 && services.length > 4 && (
                      <p className="flex items-start gap-2 rounded-md bg-muted p-2 text-xs text-muted-foreground">
                        <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
                        <span>
                          {t("Avec {n} services et aucune mise en veille, l'app peut dépasser {mo} Mo.", {
                            n: services.length,
                            mo: services.length * 110
                          })}
                        </span>
                      </p>
                    )}
                  </div>
                </Groupe>
                <Groupe titre={t('Sauvegarde')}>
                  <div className="grid gap-3">
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {t('Vos comptes, services et préférences dans un fichier, à reprendre sur une autre machine ou après une réinstallation. Les connexions ne partent pas : elles restent sur ce poste, les services importés demanderont de se reconnecter.')}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button variant="outline" size="sm" className="h-7 gap-1.5 px-3 text-xs" onClick={() => api.exportConfig()}>
                        <Download className="size-3.5" />{' '}{t('Exporter')}
                      </Button>
                      <Button variant="outline" size="sm" className="h-7 gap-1.5 px-3 text-xs" onClick={() => api.importConfig()}>
                        <Upload className="size-3.5" />{' '}{t('Importer')}
                      </Button>
                    </div>
                  </div>
                </Groupe>
              </>
            )}

            {courante.id === 'extensions' && (
              // Le navigateur n'est pas un compte, mais il a sa propre session :
              // on lui prête une fiche pour que les extensions s'y activent
              // comme ailleurs.
              <ExtensionsPanel
                state={state}
                account={
                  state.browserMode
                    ? { id: '__browser__', name: t('Mode navigateur'), color: '#64748b' }
                    : account
                }
              />
            )}

            {courante.id === 'apropos' && <AboutPanel />}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
