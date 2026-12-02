// La couleur du cadre : le cadre du shell prend la teinte de la page affichée.
//
// On lit ce que la page montre réellement (une bande en haut de la vue) plutôt
// que son CSS : le fond déclaré sur `body` est souvent blanc sous une appli qui
// peint le sien dans un conteneur (Gmail), et `theme-color` est absent ou périmé
// quand l'utilisateur change de thème dans l'appli.

const BANDE = 3; // points de haut : assez pour lisser, trop peu pour attraper du contenu
const RELEVE_MS = 2500;

/** La couleur la plus présente dans l'image, en #rrggbb. */
function dominante(image) {
  const { width, height } = image.getSize();
  if (!width || !height) return null;
  const px = image.toBitmap(); // BGRA
  const paniers = new Map();
  for (let i = 0; i + 3 < px.length; i += 4) {
    if (px[i + 3] < 200) continue;
    const [b, g, r] = [px[i], px[i + 1], px[i + 2]];
    // Regroupés à 16 niveaux par canal : un dégradé léger reste une seule couleur.
    const cle = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const p = paniers.get(cle) ?? { n: 0, r: 0, g: 0, b: 0 };
    p.n++;
    p.r += r;
    p.g += g;
    p.b += b;
    paniers.set(cle, p);
  }
  let max = null;
  for (const p of paniers.values()) if (!max || p.n > max.n) max = p;
  if (!max) return null;
  const hex = (v) => Math.round(v / max.n).toString(16).padStart(2, '0');
  return `#${hex(max.r)}${hex(max.g)}${hex(max.b)}`;
}

/**
 * @param {{ courante: () => import('electron').WebContentsView | null,
 *           actif: () => boolean,
 *           enVue?: () => boolean,
 *           emettre: (couleur: string) => void }} options
 */
function creerCadre({ courante, actif, emettre, enVue = () => true }) {
  const memoire = new WeakMap(); // vue → dernière couleur lue
  let derniere = null;

  const annoncer = (couleur) => {
    if (!couleur || couleur === derniere || !actif()) return;
    derniere = couleur;
    emettre(couleur);
  };

  async function relever(vue) {
    const wc = vue?.webContents;
    // Réglage coupé : le shell garde son thème, rien ne sert de capturer.
    if (!actif() || !wc || wc.isDestroyed() || wc.isLoadingMainFrame()) return;
    const { width } = vue.getBounds();
    if (width < 10) return;
    try {
      const image = await wc.capturePage({ x: 0, y: 0, width, height: BANDE });
      const couleur = dominante(image);
      if (!couleur) return;
      memoire.set(vue, couleur);
      if (courante() === vue) annoncer(couleur);
    } catch {
      // Vue détachée ou page en cours de destruction : on garde la couleur d'avant.
    }
  }

  // Les pages changent de thème, ouvrent un document plein écran… sans
  // naviguer : un relevé régulier de la seule vue affichée suffit. Seulement
  // quand la fenêtre est au premier plan : chaque capture demande une image au
  // compositeur, inutile pour une fenêtre qu'on ne regarde pas.
  setInterval(() => enVue() && relever(courante()), RELEVE_MS).unref?.();

  return {
    /** Branche les relevés sur les chargements d'une vue. */
    suivre(vue) {
      const wc = vue.webContents;
      let minuteur = null;
      const plusTard = () => {
        clearTimeout(minuteur);
        // La page peint son fond un peu après la fin du chargement.
        minuteur = setTimeout(() => courante() === vue && relever(vue), 400);
      };
      wc.on('did-stop-loading', plusTard);
      wc.on('did-navigate-in-page', plusTard);
      wc.once('destroyed', () => clearTimeout(minuteur));
    },
    /** La vue affichée change : sa couleur connue part aussitôt, puis on la relit. */
    montrer(vue) {
      if (!vue) return;
      annoncer(memoire.get(vue));
      setTimeout(() => courante() === vue && relever(vue), 60);
    },
    /** Le réglage revient : on oublie la dernière annonce, que la couleur reparte. */
    relancer() {
      derniere = null;
      this.montrer(courante());
    },
    actuelle: () => derniere
  };
}

module.exports = { creerCadre };
