/**
 * Noms des touches du raccourci « revenir au précédent ».
 *
 * Doit rester identique à `nomDesTouches` de `src/main/raccourcis.js`, qui
 * reconnaît la frappe : un nom qui différerait d'un côté à l'autre donnerait un
 * raccourci enregistré mais jamais déclenché.
 */

import { t } from '@/lib/i18n';

const MODIFICATEURS = new Set([
  'ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight',
  'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight'
]);

function nomDeTouche(key: string, code: string): string | null {
  if (MODIFICATEURS.has(code)) return null;
  if (/^[a-z]$/i.test(key)) return key.toUpperCase();
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  return code || null;
}

/** La frappe en cours, ou null tant qu'il n'y a que des modificateurs. */
export function nomDesTouches(e: KeyboardEvent): string | null {
  const touche = nomDeTouche(e.key, e.code);
  if (!touche) return null;
  const parties: string[] = [];
  if (e.ctrlKey) parties.push('Ctrl');
  if (e.altKey) parties.push('Alt');
  if (e.shiftKey) parties.push('Shift');
  if (e.metaKey) parties.push('Cmd');
  parties.push(touche);
  return parties.join('+');
}

/** Une touche seule volerait la frappe à toutes les pages. */
export function avecModificateur(touches: string) {
  return touches.split('+').length > 1;
}

const LISIBLES: Record<string, string> = {
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  Shift: 'Maj',
  Space: 'Espace',
  Escape: 'Échap'
};

const MAC: Record<string, string> = { Ctrl: '⌃', Alt: '⌥', Shift: '⇧', Cmd: '⌘' };

/** Les touches telles qu'on les montre : une pastille par touche. */
export function touchesAffichees(touches: string, isMac: boolean): string[] {
  return touches.split('+').map((partie) => (isMac && MAC[partie]) || (LISIBLES[partie] ? t(LISIBLES[partie]) : partie));
}
