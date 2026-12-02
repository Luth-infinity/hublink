/**
 * Le raccourci « revenir au précédent ».
 *
 * Il est intercepté ici, dans `before-input-event`, plutôt que dans les pages :
 * une webapp qui avale ses touches (Notion, Google Docs) ne le laisserait
 * jamais remonter jusqu'au preload, et le shell n'a le clavier que rarement.
 * Une seule écoute, sur tous les contenus web, couvre les deux.
 *
 * Les touches sont nommées comme dans `nomDesTouches` de
 * `src/renderer/src/lib/raccourci.ts`, qui enregistre le raccourci : les deux
 * doivent rester identiques, sinon un raccourci choisi ne serait jamais reconnu.
 */
const { app } = require('electron');

const MODIFICATEURS = new Set([
  'ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight',
  'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight'
]);

/**
 * Une lettre prend le nom que lui donne la disposition du clavier — sur un
 * AZERTY, la touche marquée A s'appelle A, pas Q. Le reste prend le nom de
 * la touche physique : Alt+chiffre ou Alt+lettre sur macOS produisent des
 * caractères spéciaux qui ne diraient rien à personne.
 */
function nomDeTouche(key, code) {
  if (MODIFICATEURS.has(code)) return null;
  if (/^[a-z]$/i.test(key || '')) return key.toUpperCase();
  if (/^Key[A-Z]$/.test(code || '')) return code.slice(3);
  if (/^Digit\d$/.test(code || '')) return code.slice(5);
  return code || null;
}

/** `{ control, alt, shift, meta, key, code }` → « Ctrl+Shift+Tab ». */
function nomDesTouches(input) {
  const touche = nomDeTouche(input.key, input.code);
  if (!touche) return null;
  const parties = [];
  if (input.control) parties.push('Ctrl');
  if (input.alt) parties.push('Alt');
  if (input.shift) parties.push('Shift');
  if (input.meta) parties.push('Cmd');
  parties.push(touche);
  return parties.join('+');
}

/**
 * Pendant qu'on choisit un nouveau raccourci dans les réglages, l'ancien ne doit
 * pas être intercepté : on ne pourrait pas le reprendre, ni le voir s'afficher.
 */
let enPause = false;

function brancher({ lire, declencher }) {
  app.on('web-contents-created', (_e, wc) => {
    wc.on('before-input-event', (event, input) => {
      if (enPause || input.type !== 'keyDown') return;
      const reglage = lire();
      if (!reglage || !reglage.actif) return;
      if (nomDesTouches(input) !== reglage.touches) return;
      event.preventDefault();
      // Touche maintenue : la page ne la reçoit pas non plus, mais on ne fait
      // pas l'aller-retour à chaque répétition.
      if (!input.isAutoRepeat) declencher();
    });
  });
}

module.exports = {
  nomDesTouches,
  brancher,
  pause: (on) => {
    enPause = Boolean(on);
  }
};
