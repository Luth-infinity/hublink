// Les couleurs du cadre, tirées de celle de la page affichée. Le texte passe
// du foncé au clair selon le fond, pour rester lisible sur un Slack aubergine
// comme sur un Gmail presque blanc.

function canaux(hex: string): [number, number, number] {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

/** Luminance relative (WCAG). */
function luminance(hex: string): number {
  const [r, g, b] = canaux(hex)
    .map((c) => c / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function melange(a: string, b: string, part: number): string {
  const x = canaux(a);
  const y = canaux(b);
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * part).toString(16).padStart(2, '0')).join('');
}

/** Un cadre sombre appelle le thème sombre du shell, sinon ses contrôles y perdent leur contraste. */
export const cadreSombre = (fond: string) => luminance(fond) <= 0.4;

export function couleursCadre(fond: string): Record<string, string> {
  const clair = !cadreSombre(fond);
  // La carte du panneau se détache à peine du cadre : un cran plus clair.
  const carte = clair ? melange(fond, '#ffffff', 0.7) : melange(fond, '#ffffff', 0.08);
  const encre = clair ? '36 38 45' : '242 242 244';
  return {
    '--cadre-fond': fond,
    '--cadre-carte': carte,
    '--cadre-texte': `rgb(${encre})`,
    '--cadre-discret': `rgb(${encre} / 0.6)`,
    '--cadre-survol': clair ? 'rgb(0 0 0 / 0.05)' : 'rgb(255 255 255 / 0.08)',
    '--cadre-actif': clair ? 'rgb(0 0 0 / 0.09)' : 'rgb(255 255 255 / 0.14)',
    '--cadre-ligne': clair ? 'rgb(0 0 0 / 0.08)' : 'rgb(255 255 255 / 0.1)'
  };
}
