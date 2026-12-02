import * as React from 'react';
import { Globe, Moon } from 'lucide-react';
import type { Apercu as DonneesApercu, AppState } from '@/types';
import { cn } from '@/lib/utils';
import { ServiceIcon } from '@/components/ServiceIcon';
import { repereLisible } from '@/lib/couleur';
import { t } from '@/lib/i18n';

const LARGEUR = 300;
// L'image garde les proportions d'une fenêtre ordinaire ; une page plus haute
// est coupée en bas, c'est son haut qu'on reconnaît.
const HAUTEUR_IMAGE = 180;
const HAUTEUR_PIED = 48;
const MARGE = 8;

/**
 * L'aperçu d'un service ou d'un onglet, à droite de la ligne survolée.
 *
 * Il ne reçoit jamais la souris : le pointeur reste sur le panneau, et le
 * calque doit continuer de laisser passer les clics vers la page.
 *
 * L'image est la page telle qu'on l'a quittée, pas telle qu'elle est : une
 * page masquée ne se capture plus. Un service jamais affiché n'en a pas, on
 * montre alors son icône.
 */
export function Apercu({
  apercu,
  etat,
  isDark
}: {
  apercu: DonneesApercu | null;
  etat: AppState | null;
  isDark: boolean;
}) {
  // Le dernier montré reste dessiné pendant qu'il s'efface.
  const [garde, setGarde] = React.useState(apercu);
  React.useEffect(() => {
    if (apercu) setGarde(apercu);
  }, [apercu]);
  const dernier = apercu ?? garde;
  if (!dernier) return null;

  const visible = Boolean(apercu);
  const hauteur = HAUTEUR_IMAGE + HAUTEUR_PIED;
  const { ancre } = dernier;
  const top = Math.min(
    Math.max(MARGE, ancre.y + ancre.height / 2 - hauteur / 2),
    window.innerHeight - hauteur - MARGE
  );
  const service = etat?.services.find((s) => s.id === dernier.id) ?? null;
  const onglet = service ? null : (etat?.tabs.find((x) => x.id === dernier.id) ?? null);

  return (
    <div
      aria-hidden
      className={cn(
        'apparait pointer-events-none fixed flex flex-col overflow-hidden rounded-lg border border-shell-border bg-shell-raised shadow-lg',
        // Un simple fondu : la carte qui glissait d'une ligne à l'autre et se
        // décalait en partant faisait trop de mouvement pour un survol.
        'transition-opacity duration-100 ease-out motion-reduce:transition-none',
        visible ? 'opacity-100' : 'opacity-0'
      )}
      style={{ left: ancre.x + ancre.width + MARGE, top, width: LARGEUR, height: hauteur }}
    >
      <div className="relative min-h-0 flex-1 overflow-hidden bg-shell">
        {dernier.image ? (
          <img
            src={dernier.image}
            alt=""
            className="size-full object-cover object-top"
            draggable={false}
          />
        ) : (
          <div className="grid size-full place-items-center">
            <div className="flex flex-col items-center gap-2 text-shell-muted">
              {service ? (
                <ServiceIcon service={service} className="size-9" textClassName="text-sm" isDark={isDark} />
              ) : onglet?.favicon ? (
                <img src={onglet.favicon} alt="" className="size-9" />
              ) : (
                <Globe className="size-8" />
              )}
              <span className="text-[11px]">
                {dernier.enVeille ? t('En veille, se recharge au clic') : t('Pas encore d’aperçu')}
              </span>
            </div>
          </div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2 border-t border-shell-border px-3" style={{ height: HAUTEUR_PIED }}>
        {dernier.couleur && (
          <span
            className="h-5 w-0.5 shrink-0 rounded-full"
            style={{ backgroundColor: repereLisible(dernier.couleur, isDark) }}
          />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12px] font-medium text-shell-foreground">{dernier.nom}</span>
          <span className="block truncate text-[11px] text-shell-muted">{dernier.hote}</span>
        </span>
        {dernier.enVeille && dernier.image && (
          <Moon className="size-3.5 shrink-0 text-shell-muted" aria-label={t('En veille')} />
        )}
      </div>
    </div>
  );
}
