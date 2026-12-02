import * as React from 'react';
import { cn, initials } from '@/lib/utils';
import type { Service } from '@/types';

type Props = {
  service: Pick<Service, 'name' | 'favicon' | 'icon' | 'emoji'>;
  className?: string;
  textClassName?: string;
  /** Adapte le contraste de l'icône au thème. */
  isDark?: boolean;
};

type Mesure = { moyenne: number; bord: number | null };

// La luminance d'une icône ne change pas : on la calcule une fois par source.
const luminanceCache = new Map<string, Mesure>();

const NEUTRE: Mesure = { moyenne: 0.5, bord: null };

/**
 * Luminance moyenne des pixels opaques, pour savoir si l'icône se noie dans le
 * fond, et celle de son pourtour opaque. On ignore le transparent : un logo
 * noir sur fond transparent doit être jugé sur son trait, pas sur son vide.
 *
 * Le pourtour compte à part : le N noir de Notion sur son carré blanc a une
 * moyenne moyenne, mais son carré se fond entièrement dans une carte blanche.
 */
function measureLuminance(img: HTMLImageElement, key: string): Mesure {
  const known = luminanceCache.get(key);
  if (known !== undefined) return known;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return NEUTRE;
    ctx.drawImage(img, 0, 0, 16, 16);
    const { data } = ctx.getImageData(0, 0, 16, 16);
    let sum = 0;
    let count = 0;
    let sumBord = 0;
    let countBord = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 32) continue;
      const l = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
      sum += l;
      count++;
      const x = (i / 4) % 16;
      const y = Math.floor(i / 4 / 16);
      if (x <= 1 || x >= 14 || y <= 1 || y >= 14) {
        sumBord += l;
        countBord++;
      }
    }
    // Un pourtour presque vide (logo détouré) n'a pas de bord à confondre.
    const value = { moyenne: count ? sum / count : 0.5, bord: countBord >= 24 ? sumBord / countBord : null };
    luminanceCache.set(key, value);
    return value;
  } catch {
    return NEUTRE;
  }
}

/**
 * Icône du service : image choisie à la main, sinon emoji, sinon favicon,
 * sinon les initiales.
 *
 * `onError` seul ne suffit pas pour le repli : quand l'échec est déjà en cache,
 * l'image est `complete` avant que React n'attache l'écouteur, aucun événement
 * ne part et on garde le glyphe « image cassée ». On vérifie donc à l'attache.
 */
export function ServiceIcon({ service, className, textClassName, isDark = false }: Props) {
  const source = service.icon || service.favicon;
  const [failed, setFailed] = React.useState(false);
  const [filter, setFilter] = React.useState<string | undefined>();
  const [lisere, setLisere] = React.useState<string | undefined>();

  React.useEffect(() => {
    setFailed(false);
    setFilter(undefined);
    setLisere(undefined);
  }, [source]);

  // Adaptation DOUCE : on ne retouche que le contraste, jamais la teinte — un
  // LinkedIn reste bleu, il cesse juste de disparaître ou de brûler.
  const adapt = React.useCallback(
    (img: HTMLImageElement) => {
      if (!source) return;
      const { moyenne, bord } = measureLuminance(img, source);
      if (isDark && moyenne < 0.28) setFilter('brightness(1.85) contrast(1.05)');
      else if (!isDark && moyenne > 0.86) setFilter('brightness(0.82) contrast(1.12)');
      else setFilter(undefined);
      // Un logo dont le pourtour a la couleur du fond perd sa forme : un fin
      // liseré la lui rend, sans toucher à ses couleurs.
      if (bord !== null && !isDark && bord > 0.85) setLisere('0 0 0 1px rgb(0 0 0 / 0.16)');
      else if (bord !== null && isDark && bord < 0.2) setLisere('0 0 0 1px rgb(255 255 255 / 0.2)');
      else setLisere(undefined);
    },
    [source, isDark]
  );

  if (service.emoji) {
    return (
      <span
        className={cn('grid shrink-0 place-items-center leading-none', className)}
        style={{ fontSize: 'min(72%, 1.1rem)' }}
        role="img"
        aria-label={service.name}
      >
        {service.emoji}
      </span>
    );
  }

  if (source && !failed) {
    return (
      <img
        ref={(node) => {
          if (!node) return;
          if (node.complete && node.naturalWidth === 0) setFailed(true);
          else if (node.complete) adapt(node);
        }}
        src={source}
        alt=""
        className={cn('shrink-0 rounded-sm object-contain', className)}
        style={filter || lisere ? { filter, boxShadow: lisere } : undefined}
        onError={() => setFailed(true)}
        onLoad={(e) => {
          const img = e.currentTarget as HTMLImageElement;
          if (img.naturalWidth === 0) setFailed(true);
          else adapt(img);
        }}
      />
    );
  }

  return (
    <span
      className={cn(
        'grid shrink-0 place-items-center rounded-sm bg-shell-active font-bold text-shell-foreground',
        textClassName,
        className
      )}
      aria-hidden
    >
      {initials(service.name)}
    </span>
  );
}
