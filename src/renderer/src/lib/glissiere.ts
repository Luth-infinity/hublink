import * as React from 'react';

/** Court : la page, elle, change sans attendre, la sélection ne doit pas traîner derrière. */
const DUREE = 200;
const COURBE = 'cubic-bezier(0.2, 0.7, 0.2, 1)';

/** La ligne surlignée : le bouton d'un service, ou la rangée d'un onglet dont le bouton porte `aria-current`. */
function ligneActive(): HTMLElement | null {
  const lignes = document.querySelectorAll<HTMLElement>('[data-panneau] [data-glissiere] [data-apercu]');
  for (const el of lignes) {
    if (el.matches('[aria-current="true"]') || el.querySelector(':scope > [aria-current="true"]')) return el;
  }
  return null;
}

/**
 * Fait glisser le fond de la sélection d'une ligne du panneau à l'autre, au lieu
 * de l'éteindre ici et de l'allumer là. Chaque ligne garde son propre fond (le
 * panneau reste juste sans animation) : le temps du trajet, il est retiré des
 * deux lignes et un fond unique, posé sous elles dans la liste (`z-index: -1`
 * dans un conteneur `isolate`), part de l'ancienne pour rejoindre la nouvelle.
 *
 * `cle` change à chaque sélection ; un changement de mode ou de largeur du
 * panneau n'est pas un trajet, la ligne d'avant n'est plus là où on la voyait.
 */
export function useSelectionGlissee(cle: string, contexte: string) {
  const avant = React.useRef<{ cle: string; contexte: string; id: string | null } | null>(null);

  React.useLayoutEffect(() => {
    const precedent = avant.current;
    const ligne = ligneActive();
    avant.current = { cle, contexte, id: ligne?.dataset.apercu ?? null };
    if (!precedent?.id || precedent.contexte !== contexte || precedent.cle === cle) return;
    // Retrouvée par son identifiant : les lignes du panneau sont remontées à
    // chaque rendu, l'élément d'avant n'est plus dans la page.
    const depart = document.querySelector<HTMLElement>(`[data-panneau] [data-glissiere] [data-apercu="${CSS.escape(precedent.id)}"]`);
    if (!ligne || !depart || depart === ligne) return;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const liste = ligne.closest<HTMLElement>('[data-glissiere]');
    if (!liste || !liste.contains(depart)) return;

    const base = liste.getBoundingClientRect();
    const place = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      return { top: r.top - base.top + liste.scrollTop, left: r.left - base.left + liste.scrollLeft, width: r.width, height: r.height };
    };
    const de = place(depart);
    const vers = place(ligne);

    const fond = document.createElement('div');
    fond.setAttribute('aria-hidden', 'true');
    Object.assign(fond.style, {
      position: 'absolute',
      zIndex: '-1',
      pointerEvents: 'none',
      top: `${vers.top}px`,
      left: `${vers.left}px`,
      width: `${vers.width}px`,
      height: `${vers.height}px`,
      borderRadius: getComputedStyle(ligne).borderRadius,
      // Le jeton, pas le style calculé : la ligne vient de changer de classe et
      // sa transition de couleur n'a pas encore commencé.
      backgroundColor: 'var(--color-shell-active)'
    });
    liste.prepend(fond);

    // Les deux lignes perdent leur fond sans transition : l'ancienne ne doit pas
    // s'éteindre sur place pendant que le fond glissant la quitte.
    for (const el of [depart, ligne]) {
      el.style.transition = 'none';
      el.style.backgroundColor = 'transparent';
    }

    const anim = fond.animate(
      [
        { transform: `translate(${de.left - vers.left}px, ${de.top - vers.top}px)`, width: `${de.width}px`, height: `${de.height}px` },
        { transform: 'none', width: `${vers.width}px`, height: `${vers.height}px` }
      ],
      { duration: DUREE, easing: COURBE }
    );

    const finir = () => {
      for (const el of [depart, ligne]) el.style.removeProperty('background-color');
      fond.remove();
      requestAnimationFrame(() => {
        for (const el of [depart, ligne]) el.style.removeProperty('transition');
      });
    };
    anim.onfinish = finir;
    anim.oncancel = finir;
    return () => anim.cancel();
  }, [cle, contexte]);
}
