# Hublink — repères pour travailler sur ce dépôt

Client desktop Electron qui range les webapps de plusieurs comptes dans une fenêtre,
avec une partition Chromium par compte. Monorepo : `src/` (application) et `site/`
(vitrine Next.js).

Le code et les commits sont **en français**, au présent, décrivant le comportement
plutôt que la modification (« Corrige l'import manquant qui cassait le démarrage »).
Les commentaires expliquent *pourquoi*, pas *quoi*.

## État au 8 décembre 2026

| | Version |
|---|---|
| Windows | **0.8.2** |
| macOS | **0.8.2** |

Les deux plateformes sont à parité, et **le restent sans rien faire** depuis la 0.5.2 :
publier une release déclenche la construction des `.dmg` sur un runner macOS de GitHub
(voir plus bas). Il n'y a plus de rattrapage à faire depuis un Mac.

## Les `.dmg` se construisent tout seuls

`.github/workflows/macos.yml` écoute la publication des releases : il construit les
deux `.dmg` sur un runner `macos-latest` et les joint à la release, quelques minutes
après la publication. Le dépôt étant public, ces minutes sont gratuites.

Il reste une chose à faire à la main : bumper `VERSION.mac` dans `site/app/vitrine.tsx`
une fois les `.dmg` en ligne. Le site annoncerait sinon une version dont les liens de
téléchargement n'existent pas encore.

`gh workflow run "Binaires macOS" -f tag=vX.Y.Z` rejoue une version déjà publiée.

Les binaires attendus par le site sont nommés `Hublink-<version>-arm64.dmg` et
`Hublink-<version>-x64.dmg`.

Depuis un Mac, `npm run dist:mac` reste évidemment possible — et `npm run dist:win`
fonctionne aussi de là (electron-builder embarque NSIS). L'inverse est impossible.

**NSIS est épinglé sur le jeu d'outils 1.2.1** (`toolsets.nsis` dans
`electron-builder.yml`). Celui par défaut (NSIS 3.0.4) n'a qu'un `makensis` Intel : sur
un Mac sans Rosetta, `dist:win` échouait sur « spawn Unknown system error -86 ». Le
1.2.1 (NSIS 3.12) a un binaire Apple Silicon ; les installeurs de la 0.6.9, les
premiers construits avec, font la même taille que ceux de la 0.6.8 à 70 Ko près.

## Procédure de release

L'ordre compte : le site se redéploie automatiquement au push sur `main`, donc pousser
le bump de version avant que les binaires n'existent afficherait des liens morts.

1. Bump `package.json` + `VERSION` dans `site/app/vitrine.tsx`, commit.
   **Pas de `.10`** : après x.y.9 vient x.(y+1).0 (0.6.9 → 0.7.0). Les 0.6.10 et
   0.6.11 sont des exceptions publiées par erreur.
2. `npm run dist:win` (et `dist:mac` sur un Mac).
3. Créer une branche, la pousser.
4. `gh release create vX.Y.Z --draft --target <sha>` avec les binaires **et
   `release/latest.yml`** — ce fichier est indispensable à la mise à jour automatique.
   **Chaque release porte un GIF léger de sa nouveauté principale**, montré en haut de
   la fenêtre « Nouveautés » : un petit motion design, **pas une capture d'écran**,
   sans texte pour servir aux deux langues. Il se fait dans `Apps/hublink-motion`
   (Remotion, hors de ce dépôt : une composition par nouveauté, 640 × 360) avec
   `npm run gif <composition>`, qui passe par `scripts/gif.sh` (12 images/s, moins de
   2 Mo ; le premier, `liens-navigateur`, pèse 164 Ko). Le GIF est joint à la
   release sous le nom `nouveaute.gif`, et appelée en première ligne du corps par
   `![](https://github.com/Luth-infinity/hublink/releases/download/vX.Y.Z/nouveaute.gif)`.
   `notesFor` la sort des puces, `summarize()` du site l'écarte. Pas de GIF pour une
   version de pur correctif sans rien à montrer.
5. Fusionner sur `main`, pousser.
6. `gh release edit vX.Y.Z --draft=false`.
7. Vérifier : liens de téléchargement en 200, bandeau du site, changelog.
8. Attendre les `.dmg` du workflow macOS, puis bumper `VERSION.mac` et pousser.

Course à surveiller entre les étapes 5 et 6 : `releases.ts` écarte les brouillons.
Si le déploiement déclenché par le push interroge l'API avant la publication, le
changelog sort sans la nouvelle version et n'y revient qu'à la revalidation, une
heure plus tard. Publier au plus vite après le push, et vérifier le changelog en
ligne plutôt que de le supposer. En 0.8.0, la section « Versions » avait disparu
entière (l'API en erreur rend une liste vide) : `vercel redeploy <url de prod>
--scope zawatsukas-projects` la rétablit sans attendre l'heure. Le site est le
projet Vercel **hublink** ; `site/.vercel` pointe vers un autre projet, « site ».

La seule CI est `.github/workflows/macos.yml`, décrit plus haut. Rien ne construit
Windows ni ne joue de tests : le reste passe par la machine de développement.

## Ce qu'il ne faut pas casser

**Le changelog du site est automatique.** `site/app/releases.ts` lit l'API des releases
GitHub — ne jamais l'écrire à la main. Le corps d'une release doit respecter
`summarize()` : lignes de plus de 25 caractères, pas de `#`, `**`, `>` ni backtick en
début de ligne, **4 puces retenues** (donc mettre les plus importantes en premier). Les
lignes d'installation commençant par `**macOS**` / `**Windows**` sont filtrées exprès.

**Piège du filtre** : dans `/^`|clic droit|Binaires/i`, le `^` ne porte que sur le
backtick. Toute ligne **contenant** « clic droit » ou « Binaires », n'importe où, est
donc jetée — le garde-fou visait les consignes d'installation, il avale aussi une phrase
qui mentionne le clic droit au milieu d'un paragraphe. C'est arrivé en 0.5.1 : les deux
puces les plus importantes ont disparu du site sans erreur ni avertissement. Écrire
« menu contextuel », et vérifier le rendu **en ligne** après publication, pas seulement
avec un vérificateur local — un équivalent Python avec `re.match` ancre tout le motif et
ne reproduit pas ce comportement.

**Le même corps de release alimente la fenêtre « Nouveautés » de l'app**
(`notesFor` dans `src/main/updates.js`, `WhatsNewDialog.tsx`) : montrée une fois au
premier lancement d'une nouvelle version (`lastSeenVersion`, écrit à la fermeture de la fenêtre), elle garde
**toutes** les lignes de la partie française, pas seulement quatre. Hors ligne, elle
retente au démarrage suivant ; une première installation ne la voit pas.

**Les notes de version s'écrivent dans les deux langues**, le site étant bilingue : le
français d'abord, puis un titre `## English` et sa traduction, puis les lignes
d'installation. `section()` découpe sur ce titre. Sans section anglaise, la page anglaise
retombe sur le français — mieux vaut ça qu'un changelog vide, mais ça se voit.

**Les versions sont par plateforme.** `const VERSION = { win, mac }` dans
`site/app/vitrine.tsx` — pas `page.tsx`, qui n'est qu'une route depuis que le
site est bilingue —, à bumper à la main en plus de `package.json`. Les deux plateformes
n'avancent pas ensemble.

**`.dmg` ne se construit que sur macOS.** electron-builder refuse explicitement :
« Build for macOS is supported only on macOS ». `hdiutil` et `codesign` sont des
binaires Apple non redistribuables. Le contournement n'est pas technique : c'est un
runner `macos-latest`, qui est un Mac.

**La mise à jour automatique ne vaut que pour Windows.** `electron-updater` est embarqué
depuis la 0.4.1 ; `latest.yml` doit être joint à chaque release. Sur macOS, Squirrel.Mac
exige une application signée et notariée, donc un compte développeur Apple payant : on
s'y contente de signaler la version et de renvoyer vers la page de la release.

## L'application est bilingue

Réglage **Langue** (Système / Français / English, `state.language`) ; « Système » suit
la langue de l'ordinateur et passe en anglais si ce n'est pas le français.

- **La clé est le texte français** : `t('Supprimer le compte « {nom} » ?', { nom })`.
  Le code reste lisible, et un libellé absent de `src/main/en.json` s'affiche en
  français au lieu de casser. Un seul dictionnaire pour le main (`src/main/i18n.js`)
  et le renderer (`src/renderer/src/lib/i18n.ts`, qui importe le même JSON).
- **Un mot, deux sens** : suffixe de contexte, retiré à l'affichage —
  `'Annuler|édition'` (Undo) à côté de `'Annuler'` (Cancel).
- **Jamais `t()` au niveau du module** : la valeur serait figée au chargement. Les
  constantes (`THEMES`, `MODES`, `UNSUPPORTED`…) gardent le français et sont traduites
  là où on les affiche.
- `React.memo(Sidebar)` reçoit `lang` en prop, sinon il ignorerait la bascule.
  Le menu natif est reconstruit (`buildMenu()`) à chaque changement ; la page
  d'accueil du navigateur est traduite à chaque requête (`startpage.js`).
- Les sous-menus prédéfinis d'Electron (`editMenu`, `windowMenu`) restent dans sa
  langue à lui : seuls leurs titres sont traduits.
- Vérifier après ajout de texte : toute clé passée à `t()` doit exister dans `en.json`,
  avec les mêmes `{variables}`.

## Deux choses peuvent occuper la zone principale

Un service, ou un onglet du navigateur. Le code l'a oublié deux fois : le bouton
d'accueil ramenait à l'adresse de l'ancien service, et le panneau laissait deux éléments
surlignés en même temps.

En ajouter une troisième suppose de reprendre `restoreActive()`, le gestionnaire
`nav:home`, la sélection affichée dans le panneau, et les bascules qui doivent se fermer
l'une l'autre (`service:select`, `tab:select`, `browser:toggle`).

**Il y en a eu trois.** WhatsApp avait son mode dédié, sa session `persist:whatsapp` et
aucun compte : il échappait au filtre de compte, au balayage de mise en veille et à la
suppression d'un compte. Ces exceptions coûtaient plus que le confort d'un bouton — il
est redevenu un service ordinaire, migré dans le premier compte au premier démarrage.
La session `persist:whatsapp` n'est plus lue : ne pas la recâbler, l'utilisateur a
rescanné son code depuis. Ne pas réintroduire de zone « solo » en bas du panneau.

## L'écran partagé

Deux services côte à côte : « Ouvrir à côté » dans le menu d'un service, ou Ctrl+clic
(⌘+clic) dans le panneau. Services seulement : le mode navigateur défait le partage
(`showTab` appelle `finirSplit`).

- **`views.current` reste la vue ACTIVE**, celle où l'on a cliqué en dernier
  (`wc.on('focus')` → `activer`). Tout ce qui agit sur `current` — barre d'adresse,
  précédent, zoom, capture, Trame — suit donc le côté actif sans rien savoir du
  partage. L'autre côté est `views.secondaire`, affiché mais sans la main.
  Changer de côté actif remet `activeServiceId` à jour (`split-actif`) : le panneau
  surligne le bon service, et celui d'à côté reçoit un repère atténué.
- Choisir dans le panneau un service déjà affiché le rend actif ; un autre service
  **remplace le côté actif**, l'autre côté ne bouge pas.
- **Le shell dessine le cadre, le principal pose les pages** : `EcranPartage.tsx`
  rend l'en-tête de chaque côté (nom, client, fermer, trait du client sur le côté
  actif) et la séparation, puis envoie les deux zones (`layout:split-bounds`).
  Avant la première mesure, `zonesCotes()` coupe la zone en deux.
- **Glisser la séparation masque les vues** et les remplace par leur image
  (`view:stills`) : le pointeur passerait sinon sur une page native et le shell ne
  recevrait plus rien. Proportion bornée à 25–75 %, retenue en `localStorage`,
  double-clic pour revenir à moitié-moitié.
- Les modales et Trame posent une image par côté (`view:stills`), pas une seule.
- L'autre côté ne dort jamais (balayage de veille) et s'efface pendant un plein
  écran vidéo. Partir en mode vidéo ferme le côté actif : l'autre reprend la place.
- Le partage n'est pas retenu au redémarrage.

## Le précédent et les aperçus au survol

Deux réglages des Paramètres, sous le thème, actifs par défaut (0.7.7).

**Le raccourci « précédent »** (`raccourciPrecedent`, Ctrl+Tab par défaut) ramène au
service ou à l'onglet affiché juste avant, chaque mode suivant le sien (`App.tsx`).
Il est capté dans le principal (`src/main/raccourcis.js`, `before-input-event` sur
tous les contenus web) : Notion ou Docs avalent les touches avant le preload.
**Les touches sont nommées à deux endroits** : `nomDesTouches` du principal et celui
de `src/renderer/src/lib/raccourci.ts`, qui enregistre le raccourci. Les deux doivent
rester identiques, sinon un raccourci choisi n'est jamais reconnu. L'écoute est mise
en pause pendant l'enregistrement (`raccourci:pause`), et les raccourcis déjà pris
par l'app sont refusés. Pour tester : `webContents.sendInputEvent`, pas
`Input.dispatchKeyEvent` de CDP, qui ne passe pas par `before-input-event`.

**L'aperçu montre la page telle qu'on l'a quittée.** Une vue masquée ne se capture
plus : `capturePage` ne répond jamais, même avec `stayHidden` (mesuré). La capture
part donc dans `show()` et `showTab()` juste avant de masquer la vue
(`retenirApercu`, environ 13 ms, JPEG de 480 points, 40 au plus). La carte vit dans
le calque (`Apercu.tsx`), pas dans la fenêtre principale. Rien pour le service
affiché ni pour l'autre côté d'un écran partagé, et rien des autres clients en mode
discrétion : ils fuiteraient pendant un partage d'écran.
La carte n'a qu'un fondu de 100 ms : elle glissait d'une ligne à l'autre et se
décalait en partant, « un peu trop animée » (0.8.0).

## Les fonctions se retirent, les Paramètres se rangent par sections

Discrétion, mode navigateur, Trame et capture se retirent de l'interface
(`state.fonctions`, section « Fonctions » des Paramètres, IPC `app:set-fonction`).
Une fonction retirée perd son bouton, son raccourci et son entrée du menu natif
(`buildMenu()` est refait). **Retirer arrête aussi** : la discrétion se coupe, le
mode navigateur se ferme et `browser:toggle` refuse de le rouvrir. Sans quoi on
resterait coincé dedans sans bouton pour en sortir.

Les Paramètres ont une colonne de sections (Général, Comptes, Fonctions, Mode
navigateur, YouTube, Trame, Mémoire et sauvegarde, Extensions, À propos) : la
page « Général » unique empilait quinze réglages. Les réglages d'une fonction
retirée restent modifiables, sous un rappel « Réafficher ».

**Les extensions n'ont qu'une entrée** : le bouton du pied du panneau, au-dessus
des Paramètres. Il ouvre les popups, active par client et mène à la gestion. Le
bouton de la barre du haut faisait doublon : ne pas le remettre.

## Le filtre de comptes est une sélection

`activeAccountIds` (une liste) remplace `activeAccountId` depuis les vues sur mesure ;
`normalize()` migre l'ancien champ. Liste vide = tous ; un compte = liste plate et
teinte du shell ; plusieurs = liste regroupée par compte, shell neutre.

**Tout cocher s'écrit liste vide**, des deux côtés (`normaliserSelection` dans le
store, `normaliser` dans `src/renderer/src/lib/selection.ts`). Sinon un compte créé
plus tard resterait hors de la vue de qui voulait tout voir, et une vue enregistrée
ne se reconnaîtrait plus une fois appliquée.

Les vues (`views`) sont des sélections nommées : dans le panneau sous « Tous », et
dans le cycle des flèches entre « Tous » et les comptes. Leur nom se tape dans une
modale de la fenêtre principale (`ViewDialog`) : **le calque est `focusable: false`,
il ne reçoit jamais le clavier**.

## Le mode vidéo déménage la vue

`src/main/videomode.js` sort la page dans une petite fenêtre qui reste au-dessus.
Elle est composée comme la principale — vue native en haut, HTML en bas — parce que
**Document Picture-in-Picture ne marche pas dans Electron** : l'API est exposée par
Chromium mais `requestWindow()` répond « Internal error: no window », faute de
fenêtre côté navigateur. L'incrustation de Chromium, elle, ne se pilote pas : ni
volume, ni bouton à nous.

La vue est **déplacée**, pas recréée (`views.detacherPourVideo` / `reprendreDeVideo`) :
la lecture continue. Tant qu'elle est dehors, elle n'appartient plus à la fenêtre
principale — le balayage de mise en veille la saute, et `show()` la rappelle en
refermant la vidéo d'abord.

Ce sont **deux fenêtres** : celle de l'image, que la vue occupe entièrement, et un
voile transparent posé dessus qui porte les commandes. Une seule ne suffit pas — la
vue native se peint au-dessus du HTML de sa fenêtre, et lui réserver une bande en
dessous bordait la vidéo d'un bandeau noir permanent.

**Les deux fenêtres sont indépendantes, surtout pas parent et enfant.** Windows
impose qu'un propriétaire reste sous ce qu'il possède : marquer le voile « au-dessus
de tout » faisait perdre ce rang à la fenêtre de l'image, et un jeu en plein écran
venait s'intercaler entre les deux — commandes flottant sur la partie, vidéo enfouie
dessous. `rappelerLOrdre()` les repose toutes les 1,2 s, l'image d'abord, le voile
ensuite : le dernier posé est celui du dessus.

Le voile suit les **bornes de contenu** de l'image, pas ses bornes de fenêtre : une
fenêtre sans cadre mais redimensionnable garde une bordure invisible de six points,
qui décalait le voile d'autant.

Le déplacement se fait à la main (`video:deplacer`) : une zone
`-webkit-app-region: drag` dans le voile déplacerait le voile seul. **La boucle reporte la
taille à chaque pas** : `setPosition` seul faisait grandir la fenêtre de deux points
par appel — sans cadre mais redimensionnable, elle garde une bordure invisible
qu'Electron rajoutait à chaque fois. Vingt appels aux mêmes coordonnées la faisaient
passer de 486 à 526 points de large, et un glisser en fait soixante par seconde.

Au repos on ne voit que l'image, et le bouton du lecteur s'il y en a un ; les
commandes ne paraissent qu'au survol, avec un dégradé qui monte du bas. Comme rien ne peut survoler une vue native, le survol se devine en regardant
où est le curseur (`screen.getCursorScreenPoint`, toutes les 200 ms tant que la
fenêtre est ouverte) — la bande, en HTML, ne recevrait rien quand le pointeur est sur
l'image.

La molette ne fait pas défiler la page sortie : une page qui glisserait derrière une
image fixe n'aurait aucun sens. **Elle ne règle le son nulle part**, pas même sur le
haut-parleur : le son ne se change qu'au curseur et au clic. Windows envoie la molette
à la fenêtre qui est sous le curseur, même quand on est dans une autre
(`MouseWheelRouting = 2`, le réglage par défaut), et la fenêtre vidéo ne prend jamais
le premier plan : chaque coup de molette qui lui parvient vient d'ailleurs. Posée au
bord d'un jeu, elle recevait ceux de la partie dès que le curseur passait dessus. La
molette a d'abord compté la distance (une MX Master vidait le son d'un lancer), puis a
été retirée de l'image, puis du haut-parleur : ne pas la remettre.

**Sur YouTube, le son passe par le lecteur** (`sonYouTube` dans `guest.js` :
`setVolume`, `mute`, `getVolume` dans le monde de la page), jamais par l'élément. Le
lecteur réapplique son propre niveau à chaque publicité et à chaque vidéo suivante.
Mesuré avec l'élément monté à 100 % et le lecteur resté à 50 : 28 % pendant la
publicité, 23 % sur la vidéo d'après. C'était le son qui « baisse tout seul ». La barre
lit aussi le niveau **du lecteur** : YouTube normalise l'élément (100 % devient 0,46
sur un clip très fort), et renvoyer cette valeur au lecteur baisserait le son d'autant
à chaque geste.

Si le son baisse encore, regarder s'il **revient** : Windows baisse les autres sons de
80 % pendant un appel (onglet Communications, valeur par défaut), et Discord a son
propre réglage d'atténuation. Ceux-là coupent d'un coup et remontent ensuite ; ils ne
se corrigent pas dans Hublink.

**La fenêtre décline le premier plan** (`focusable: false`). Sans cela, cliquer sur la
pause pendant une partie sortait le jeu du plein écran et la vidéo se retrouvait
derrière : il fallait aller la rechercher. Les clics lui parviennent quand même — elle
n'est pas `WS_EX_TRANSPARENT`, seulement `WS_EX_NOACTIVATE`, comme l'incrustation de
Chromium. En contrepartie elle n'a jamais le clavier : **pas de raccourcis dans la
barre**, tout passe par les boutons. Son rang de fenêtre au-dessus des autres est
réaffirmé toutes les deux secondes, une application passée en plein écran le lui faisant
perdre sans que Windows le signale.

La page n'est pas remaniée : tout devient `visibility: hidden`, et la vidéo repasse
visible. Déplacer l'élément dans le DOM serait plus simple, mais les lecteurs le
remettent aussitôt en place.

**Fixer le cadre du lecteur plutôt que la vidéo ne marche pas** : les lecteurs
dimensionnent leurs conteneurs eux-mêmes, et l'image devenait noire. C'est bien la
vidéo qu'on fixe.

En contrepartie, sortir la vidéo de son flux effondre le lecteur, et son bouton
« Passer » se retrouve sans dimensions ni position utilisables. **Ne jamais juger de
sa visibilité sur un rectangle** : `checkVisibility({ visibilityProperty: false })`
répond sur le rendu lui-même, et ignore le `visibility` que nous avons éteint pour
toute la page. Un bouton mesuré à 0 × 0 est ainsi relayé correctement — c'est ce qui
empêchait d'ignorer une publicité YouTube.

Le bouton « Passer » n'est pas inventé : on cherche dans le cadre du lecteur un
bouton visible qui promet de passer quelque chose, et on le relaie.

**YouTube ignore un clic fabriqué par script sur son bouton.** Mesuré pendant une
vraie publicité : `element.click()` laisse la publicité en place, un clic envoyé par
`webContents.sendInputEvent` à l'endroit du bouton la fait disparaître. Le relais
passe donc par un vrai clic : la page marque le bouton, rend l'image transparente au
pointeur (`html.hublink-clic`, l'image reste peinte — rien ne clignote), fait défiler
le bouton dans la vue, et envoie ses coordonnées (`video:cliquer-ici`) ; le principal
clique, puis la page remet tout en place. Seule la vue vidéo peut demander ce clic.

**Un bouton, jamais un conteneur ni un lien.** En français le bouton dit « Ignorer »
(`button.ytp-skip-ad-button`), et YouTube l'entoure de conteneurs qui portent le même
nom et le même texte — dont `…__skip-or-preview-container`, de la taille du lecteur.
Le retenir faisait paraître une pastille inerte ; un vrai clic en son centre ouvrirait
le site de l'annonceur. La recherche exige `button` ou `[role="button"]`.

Mes premiers essais « éprouvés sur youtube.com » posaient de **faux** boutons munis
d'un simple écouteur : ils acceptaient le clic synthétique, le vrai non. Un faux bouton
ne prouve rien s'il ne refuse pas, comme YouTube, les clics où `event.isTrusted` est
faux.

La chaîne est éprouvée sur un lecteur calqué sur la structure réelle (bouton dans un
`ytp-skip-ad` de hauteur nulle, lui-même dans le conteneur de la taille du lecteur),
posé sous un bandeau pour que le bouton tombe hors de la petite fenêtre, et dont le
bouton ne compte que les clics authentiques : un vrai clic lui parvient, aucun ne
tombe sur le conteneur, et le défilement est rendu. Obtenir une publicité désactivable
à la demande est une loterie — YouTube les espace pour un visiteur qui en a déjà vu,
et beaucoup ne sont pas désactivables.

**« Passer rapidement » ne se cherche pas dans la page, il se lit.** Sur une séquence
sponsorisée que les spectateurs sautent, YouTube (Premium) propose ce bouton — le
« smart skip ». Son lecteur ne le dessine qu'après un geste : commandes affichées *et*
survol du lecteur, avance au clavier, appui long. Dans la fenêtre vidéo, aucun de ces
gestes n'arrive à son lecteur, et le bouton n'existe jamais dans le DOM — mesuré. On
lit donc la réponse de la page, dans le monde de la page (`executeInMainWorld`) :
`movie_player.getWatchNextResponse().playerOverlays.playerOverlayRenderer
.timelyActionsOverlayViewModel.timelyActionsOverlayViewModel.timelyActions[].timelyActionViewModel`
— le même chemin que lit le lecteur de YouTube. Chaque passage a son début, sa fin, et
une commande `seekToVideoTimestampCommand` (`offsetFromVideoStartMilliseconds`), parfois
enveloppée, qui dit où mène le bouton. La fenêtre vidéo le montre pendant tout le
passage, et « passer » y fait sauter la vidéo.

Deux gardes : un bouton présent dans le DOM passe avant (c'est lui qui ignore une
publicité), et **rien n'est proposé pendant une publicité** (`#movie_player.ad-showing`)
— l'image est alors celle de l'annonce, dont les secondes tombaient dans le passage.
Les données de YouTube marquées `isCounterfactual` (groupe témoin) sont écartées, comme
le fait YouTube.

Ces données ne sont servies qu'aux comptes Premium. Relevées sur un vrai compte : la
commande du bouton est un `serialCommand` de cinq commandes (masquer le repère,
bandeau « Avance rapide », sondage, **le saut**, masquer le bouton) ; le passage court
de 35,9 à 70,4 s et le bouton mène à 80,4 s — plus loin que la fin du passage, d'où
l'intérêt de lire la cible plutôt que la fin. Sur cette vidéo, en mode vidéo : rien à
24 s, « Passer rapidement » à 47 s, aucun bouton de YouTube dans la page, saut à 80,4 s,
plus rien ensuite. La garde des publicités a été éprouvée à part, en injectant un
passage dans `ytInitialData` (interception CDP `Fetch` de la page `watch`) : sans elle,
la pastille s'affichait pendant l'annonce.

## Les sponsors YouTube se sautent tout seuls

Réglage « Passer les sponsors sur YouTube » (`skipSponsors`, actif par défaut). Les
passages viennent de **SponsorBlock** (`src/main/sponsors.js`), pas du « Passer
rapidement » de YouTube : celui-ci est réservé aux abonnés Premium, et désigne le
passage *le plus sauté*, choisi par un algorithme (`algorithmId: llm_duplo…`) — une
intro ou un récapitulatif aussi bien qu'une publicité. Sauter sans demander exige de
savoir ce qu'on saute. Seules les catégories `sponsor` et `selfpromo` sont retenues.

Le service ne reçoit que les **quatre premiers caractères du SHA-256** de l'identifiant
de la vidéo, et répond pour toutes celles qui partagent ce préfixe. Données sous
licence CC BY-NC-SA 4.0 : SponsorBlock est nommé dans le réglage.

Le saut vit dans `src/preload/guest.js`, dans toutes les pages `youtube.com` (services
et onglets) : un `timeupdate` capturé sur `window` — il ne remonte pas, mais se capture,
ce qui évite de suivre les lecteurs que YouTube remplace. La vidéo est repérée par
`?v=` : YouTube change de vidéo sans recharger la page. Règles :

- chaque passage n'est sauté **qu'une fois** par vidéo — revenir en arrière, c'est
  l'avoir choisi ;
- jamais pendant une publicité (`#movie_player.ad-showing`) ni en pause ;
- un message « Sponsor passé · Revenir » dans Hublink, seulement si la page est celle
  qu'on regarde (`views.current`) ; dans la fenêtre vidéo, c'est sa barre qui le dit ;
- couper le réglage prévient aussitôt les pages ouvertes (`sponsors:reglage`).

Éprouvé sur une vraie vidéo (sponsor marqué de 35,5 à 82,8 s) : saut de 35,7 à 82,8 s,
message affiché, « Revenir » ramène à 35,5 s sans second saut ; dans la fenêtre vidéo,
saut et « Sponsor passé » dans la barre, aucun message dans Hublink, « Revenir » fait
reparaître le « Passer rapidement » de YouTube pour qui voudrait sauter à la main ;
réglage coupé, la lecture traverse le passage.

**Tester la lecture YouTube en automatique est capricieux.** Une fenêtre réduite ou
masquée rend `document.hidden` vrai, et YouTube ne charge plus rien : lancer Electron
avec `--disable-backgrounding-occluded-windows --disable-renderer-backgrounding` et
afficher la fenêtre (`showInactive`). Des profils vierges rechargés à la chaîne finissent
par ne plus démarrer du tout (lecteur « non lancé », pas de flux) ; un profil connecté
à un compte Premium, sans publicité, lit sans histoire. Piloter la lecture par l'API du
lecteur (`movie_player.seekTo`, `playVideo`, `mute`) plutôt que par l'élément `video`.

**Les onglets du navigateur ont un preload depuis la 0.5.3** — le même que les
services, avec `--hublink-onglet`, qui écarte la pastille de non-lus et la
proposition d'enregistrer un mot de passe. Ni les clés d'accès ni les notifications
n'y sont neutralisées : un navigateur doit se comporter en navigateur.

## L'ambiance YouTube prolonge la vidéo derrière la page

Réglage `ambiance` (coupé par défaut), basculé depuis la barre du haut — l'interrupteur
« Ambiance » n'y paraît que sur `youtube.com` — ou depuis les réglages. Tout vit dans
`src/preload/guest.js`, sur les pages `/watch` seulement :

- la vidéo est recopiée **à chaque image** (`requestVideoFrameCallback`, pas un minuteur)
  dans une toile de 384 points, posée en `position: fixed; z-index: -1` sous `html`,
  avec un flou léger. Sous 256 × 256 points, Chromium garde la toile hors de la carte
  graphique : ne pas descendre en dessous ;
- deux couches, **centrées sur le lecteur** : un **halo** (la vidéo agrandie de 30 %
  depuis le centre du lecteur, bords fondus par un masque recalculé seulement quand le
  lecteur bouge) et, au loin, les **bords étirés d'une copie de 8 points de large**
  jusqu'à ceux de la page. Trois essais écartés par Lucas : des taches de couleurs
  (toile de 48 points, 15 images/s, fondu) — ternes, pas fluides ; la vidéo entière
  agrandie à toute la page — « ça fait doublon », les personnages réapparaissaient à
  une autre échelle ; les bords étirés depuis l'image pleine (0.6.1) — « de longues
  lignes ». Plus la copie étirée est petite, plus le fond est lisse : 32 points
  laissaient encore des bandes. Aucun `transform: scale` sur la toile : il décalerait
  le fond du lecteur ;
- la page devient translucide en vidant `--yt-spec-base-background` sur `ytd-app`. Cette
  variable n'est pas définie sur `html` : la couleur de fond rendue aux tiroirs et menus
  est donc fixée par thème (`--hublink-fond`) ;
- la lisibilité est rendue au **texte**, pas prise à l'image : gris secondaires relevés
  et ombre douce. Un voile épais éteignait les couleurs, un voile léger seul laissait
  une scène claire effacer les textes gris ;
- **les bandes noires incrustées dans l'image** (film au format cinéma encodé en 16:9,
  fréquent sur les bandes-annonces) sont détectées une fois par seconde sur une copie
  de 64 points (rangées et colonnes entièrement sous 26/255), et l'ambiance part du
  bord de l'image réelle. Sans cela, elle prolongeait du noir — signalé par Lucas sur
  une vidéo Marvel. Cadrage retenu après deux relevés identiques, jamais sous un tiers
  de l'image (une scène sombre n'est pas une bande), remis à zéro quand `currentSrc`
  change : YouTube garde le même élément d'une vidéo à l'autre ;
- masquée en plein écran et dans la fenêtre vidéo (`html.hublink-sortie`).

## Les vidéos YouTube se téléchargent par yt-dlp

Bouton « Télécharger » dans la barre, **seulement sur une page de vidéo** (`/watch?v=`
ou `/shorts/`, `estVideoYouTube` des deux côtés) : ni l'accueil de YouTube, ni une
recherche, ni un autre site. Le menu propose MP4 1080p / 720p / qualité maximale,
MP3, M4A, WAV, la miniature, et rappelle le dossier de destination. Ce dossier est un
réglage (`dossierVideos`, vide = Téléchargements du système), choisi dans les
Paramètres ou depuis le menu ; il n'est pas exporté avec la configuration, un chemin
n'ayant pas de sens sur une autre machine.

Tout vit dans `src/main/videos.js` :

- **yt-dlp et ffmpeg ne sont pas embarqués** : ils arrivent au premier usage dans
  `userData/outils` (environ 100 Mo sur le disque, 48 Mo transférés). yt-dlp vient de la
  dernière release GitHub, ffmpeg de `ffmpeg-static` en version figée (b6.1.1) — six fois
  plus léger que les archives complètes. Pas de ffmpeg Windows ARM : le x64 y tourne en
  émulation.
- **yt-dlp se met à jour** (`-U`) au premier téléchargement de chaque lancement :
  YouTube casse les versions de quelques semaines.
- **yt-dlp exige un moteur JavaScript pour YouTube**. C'est Electron lui-même :
  `--js-runtimes node:<process.execPath>` avec `ELECTRON_RUN_AS_NODE=1` dans
  l'environnement. Mesuré : Node 24 annoncé, formats complets. Ne pas désactiver le
  fusible `RunAsNode` sans prévoir autre chose.
- **Le MP4 préfère le H.264 + AAC** (`-S res:1080,vcodec:h264,acodec:m4a`) : le VP9 ou
  l'AV1 servis d'abord par YouTube ne s'ouvrent pas partout (PowerPoint, montage).
  « Qualité maximale » lève cette préférence, le H.264 de YouTube s'arrêtant au 1080p.
- `--no-mtime`, sinon le fichier prend la date de mise en ligne et se range des années
  en arrière ; `--no-playlist`, une vidéo ouverte depuis une liste porte `&list=`.
- **yt-dlp reçoit les cookies YouTube et Google de la page** (`fichierCookies`, au
  format Netscape, `--cookies`). Sans eux, YouTube répond « Sign in to confirm you're
  not a bot » après une dizaine de téléchargements depuis la même connexion — c'est
  arrivé dès le lendemain de la 0.6.3. **Une session anonyme ne suffit pas** (mesuré
  dans la démo) : il faut être connecté à YouTube dans la page ; Lucas l'a confirmé
  connecté. Le fichier est en `0600` dans le dossier temporaire et effacé à la fin. La
  page est cherchée par son adresse avant la vue courante : elle peut être sortie en
  mode vidéo. Si un jour même connecté ne suffit plus, la piste est un fournisseur de
  jetons PO (`bgutil-ytdlp-pot-provider`).
- **Les erreurs se reconnaissent sur des phrases entières.** La 0.6.3 cherchait « age »
  pour la limite d'âge : le motif attrapait « page » et « message », et affichait
  « YouTube demande une connexion » pour le blocage anti-robot.
- La progression passe par les événements des téléchargements ordinaires : même
  bouton, même panneau. Une vidéo MP4 arrive en deux flux ; la taille annoncée
  (`filesize_approx`) couvre les deux et les octets s'additionnent, sinon la barre
  repartirait de zéro. `--print` implique `--quiet` : `--progress` est indispensable.
- La miniature n'a pas d'étape `after_move` : son chemin se lit en `after_video`.
- **Annuler** tue l'arbre de processus (`taskkill /t`, sinon ffmpeg reste orphelin) et
  efface les `.part`, `.ytdl` et flux intermédiaires (`.f137.mp4`) relevés dans la
  progression — un `.part` de 226 Mo restait sinon dans le dossier.

Non testé sur macOS (binaires `yt-dlp_macos` et ffmpeg darwin prévus).

## Le bouton du mode vidéo suit la page

`media:presence`, envoyé par `guest.js` toutes les secondes s'il change : une `<video>`
visible d'au moins 200 × 110 points hors aperçus de miniatures, ou le cadre d'un lecteur
connu (YouTube embed, Vimeo, Dailymotion, Twitch). Le signal natif
`media-started-playing` servait avant : il partait pour un son de notification de Teams
ou Slack et pour les aperçus au survol de YouTube, et ne retombait qu'au rechargement,
que YouTube ne fait jamais. Le mini-lecteur de YouTube compte comme une vidéo.

## Les suggestions de la barre d'adresse

La liste vit dans le calque (elle doit passer par-dessus la page), le clavier reste
dans le champ, et **le principal tient la liste et la ligne active**
(`src/main/suggestions.js`) : le champ et la liste sont dans deux fenêtres, il faut
qu'elles désignent toujours la même ligne. Le champ n'envoie que le texte, les flèches
et Entrée ; le calque ne reçoit la souris que sur la liste, pour que le champ reste
cliquable.

Favoris et historique d'abord, instantanés et sans rien envoyer ; les suggestions du
moteur complètent ensuite, et une réponse arrivée après une frappe plus récente est
jetée. Ce qui ressemble à une adresse n'est jamais envoyé au moteur.

**Sans `oe=utf-8`, le service répond en Latin-1** (`charset=ISO-8859-1`) : lu comme de
l'UTF-8, « météo » devenait « m�t�o ». On décode aussi selon l'en-tête annoncé.

**Ce qui faisait clignoter la liste**, mesuré en relevant le nombre de lignes toutes
les 25 ms pendant qu'on tape « iphone » :

- les suggestions du moteur étaient jetées à chaque lettre puis rendues un instant
  plus tard — la liste passait de 8 lignes à 2 puis à 8. Elles restent désormais,
  **estompées** (`perime`), jusqu'à l'arrivée des nouvelles ;
- les lignes étaient identifiées par leur position, donc recréées dès qu'une ligne
  bougeait au-dessus. Les suggestions du moteur sont tenues par leur **rang** et
  changent de texte sur place ; la saisie garde toujours la même clé.

Après correction, la liste ne descend plus sous 7 lignes et deux lignes seulement sont
recréées sur toute la frappe. La hauteur est fixée par ligne (`LIGNE = 32`) pour
pouvoir s'animer — une hauteur automatique ne se transitionne pas —, le surlignage est
un fond unique qui glisse, et la liste s'efface en fondu avant de disparaître, en
cessant aussitôt de compter pour le pointeur. Elle prend la largeur de la barre
entière (`[data-barre-adresse]`), pas celle du champ.

## Le partage d'écran est à nous aussi

Chromium demande normalement quoi partager. Electron n'a pas ce sélecteur : sans
`setDisplayMediaRequestHandler`, `getDisplayMedia` reste sans réponse et **la webapp
n'affiche même pas son bouton**. Teams se contentait de ne rien proposer, sans dire
pourquoi. `src/main/partageecran.js` relève les sources avec `desktopCapturer` et
ouvre `PartageEcran.tsx`, qui les montre avec leur aperçu.

Le gestionnaire vaut **par session** : il est posé dans `ensureSession`, un compte
branché ne fait rien pour les autres. Et `display-capture` est accordée sans question
dans le gestionnaire de permissions : le sélecteur est déjà la question, et mieux
posée puisqu'il montre ce qui sera visible.

**Rien n'est présélectionné, et le son est une case décochée** (0.5.9). Le sélecteur
choisissait d'office le premier écran : Entrée ou « Partager » envoyait tout le bureau
à la réunion alors qu'on voulait une fenêtre. Sur deux moniteurs, une appli en plein
écran a la même vignette que l'écran qui la porte — rien ne le signalait. Et
`audio: 'loopback'` partait dès que la page demandait du son (Teams le demande
toujours) : il capte **tout** le son de l'ordinateur, la musique de fond comprise.
La doc d'Electron le dit réservé à Windows ; mesuré sur macOS 26, il rend bien une
piste « System audio ».

- **`useSystemPicker: true` ne marche pas** (macOS 26.6.2, Electron 41, mesuré) : aucun
  sélecteur natif sur aucun écran, gestionnaire jamais appelé, la page reçoit
  `AbortError: Timeout starting video source`. Ne pas y revenir sans le re-mesurer.
- **Le cadrage sur une fenêtre fonctionne**, son joint ou non : fenêtre de 640 × 400
  visée, image de 640 × 400 capturée, et c'est bien la fenêtre qu'on y voit.
- **Piège de mesure** : `track.getSettings()` lu dès la résolution de
  `getDisplayMedia` a annoncé une fois la taille de l'écran (2560 × 1080) pour une
  fenêtre. Lu après une seconde de lecture, il donne la bonne taille. Juger sur une
  image capturée, jamais sur les réglages lus à chaud.

## Le cadre prend la couleur de la page

Depuis la 0.7.8, le panneau et la page sont deux cartes posées sur un cadre (14 px
de marge partout) qui prend la couleur de la page affichée : aubergine sur Slack,
presque blanc sur Gmail.

- **La couleur se lit à l'écran, pas dans le CSS** (`src/main/cadre.js`) : couleur
  dominante d'une bande de 3 points en haut de la vue (`capturePage`). Le fond de
  `body` est souvent blanc sous une appli qui peint le sien ailleurs, et
  `theme-color` manque ou retarde sur le thème choisi dans l'appli. Relevé après
  chaque chargement et toutes les 2,5 s, retenu par vue : revenir sur un service
  renvoie sa couleur aussitôt.
- **Le fondu passe par des propriétés enregistrées** (`@property --cadre-*` dans
  `index.css`) : une variable CSS ordinaire ne s'interpole pas. Le shell
  surcharge ses jetons `--shell-*` sous `html.cadre-page`.
- **Le thème du shell suit le cadre** (`cadreSombre`, `App.tsx`), pas le système :
  sur un cadre sombre, l'interrupteur et le bouton de mise à jour gardaient leurs
  couleurs claires (1,1:1). L'interrupteur éteint est foncé exprès (3,6 à 4,5:1).
- La vue a des coins arrondis (`setBorderRadius`), retirés en plein écran et dans
  la fenêtre vidéo. L'ombre et le contour de la page sont dessinés par le shell,
  autour de la zone `[data-page]` : la vue native passe par-dessus, pas autour.
- Seules les couleurs fondent : la page change d'un coup, une vue native ne se
  fond pas.
- **La couleur se coupe** (« Couleur de la page », `cadreCouleur`, 0.7.9) : des
  utilisateurs voulaient garder leur thème. Les cartes restent : la classe `cadre`
  porte la mise en page, `cadre-page` seulement les couleurs. Coupé, le principal
  ne capture plus rien, et `relancer()` renvoie la couleur dès qu'on rallume.
- **La bascule ne s'anime pas, elle se relaie** (`poser` dans `views.js`) : la
  nouvelle vue est posée tout de suite, sous l'ancienne, qui ne part qu'une fois
  la nouvelle peinte (deux `requestAnimationFrame`, 150 ms au plus). Pas de fond
  blanc, pas d'attente : le `show` répond en 10 à 40 ms. La 0.8.0 animait Ctrl+Tab
  (capture de la page quittée en plein format, JPEG envoyé au shell, recul et
  montée en 380 ms) : un bon quart de seconde avant que la page ne paraisse,
  jugé « carrément moins fluide ». Ne pas y revenir.
- Les couleurs du cadre fondent en 220 ms : à 600 ms elles traînaient derrière
  une page déjà là. Le relevé périodique ne capture que si la fenêtre a le focus.
- **La sélection du panneau glisse** d'une ligne à l'autre (`useSelectionGlissee`,
  `lib/glissiere.ts`, 200 ms), au clic comme au raccourci : un fond unique posé
  sous les lignes dans la liste `[data-glissiere]` (`isolate`, `z-index: -1`).
- **Les lignes du panneau sont des fonctions appelées** (`{ServiceRow({ … })}`),
  jamais des composants `<ServiceRow />` : déclarées dans le rendu, elles
  changeaient de type à chaque fois et React remontait tout le panneau. Une
  bascule fait plusieurs rendus : logos rechargés, surlignage repeint, la
  sélection clignotait. Mesuré après : zéro ligne remontée sur dix bascules.
- **Sous Windows, la barre de titre native est cachée** (`titleBarStyle: 'hidden'`
  et `titleBarOverlay`) : elle ne savait être que claire ou sombre et tranchait
  sur le cadre. La barre d'outils du shell prend le haut ; les trois boutons
  natifs restent, teints comme elle (`fenetre:barre`, couleurs ramenées en
  `#rrggbb` par une toile). Leur zone se réserve par `env(titlebar-area-*)`.
- **Un logo dont le pourtour a la couleur du fond reçoit un liseré**
  (`ServiceIcon.tsx`) : le carré blanc de Notion disparaissait sur une carte
  blanche, la moyenne seule ne le voyait pas.

## Le calque ne suit le pointeur que s'il en a l'usage

Sous Windows, une fenêtre qui laisse passer les clics mais reçoit les mouvements
(`setIgnoreMouseEvents(true, { forward: true })`) impose quand même son curseur.
Depuis l'aperçu au survol, le calque restait ouvert sur toute la fenêtre pendant
qu'on survolait le panneau : la main des boutons et sa flèche alternaient à chaque
mouvement. Le calque dit désormais s'il a un message ou des suggestions à l'écran
(`overlay:suivre`) ; sinon il est transparent sans `forward` (`calqueTransparent`).

## Les couleurs de compte sont libres, leur affichage non

20 pastilles, plus un curseur de teinte et un code hexadécimal : la couleur choisie
est enregistrée **telle quelle**, et c'est l'affichage qui la rend lisible
(`src/renderer/src/lib/couleur.ts`, calculs en OKLCH) :

- la **vignette** garde la couleur exacte ; ses initiales passent du blanc au quasi
  noir sous 3:1 (`initialesSur`) — le blanc sur le jaune de la palette tombait à 1,9:1 ;
- les **repères du panneau** gardent la teinte, mais leur luminosité est poussée
  jusqu'à 3,2:1 sur le fond du thème (`repereLisible`) : un marine disparaissait en
  sombre, un jaune en clair. Les couleurs déjà lisibles ne bougent pas.

Le même sélecteur (`ChoixCouleur.tsx`) sert à la **teinte du mode navigateur**, avec
le neutre en tête ; les réglages n'envoient au principal que le dernier choix du
curseur (200 ms), chaque envoi réécrivant la configuration et rechargeant les pages
d'accueil. Cette teinte est recopiée dans le CSS de la page d'accueil :
`teinteValide` (store.js) n'y laisse entrer qu'un `#rrggbb`, à la saisie, au
chargement comme à l'import.

Ne pas corriger la couleur à l'enregistrement : changer de thème doit suffire à la
réajuster, et l'utilisateur doit retrouver dans le champ le code qu'il a tapé.

## Trame, l'assistante

Bouton « Trame » dans la barre (Ctrl+J, relayé par `guest.js` depuis les pages et par
le shell — la fenêtre sans cadre n'a pas de menu sous Windows). **Absente du mode
navigateur** : elle lit les services d'un client, un onglet n'appartient à aucun.

- **S'ouvre comme une modale** (`trameOpen` compte dans `overlayOpen`) : la vue est
  masquée et remplacée par son image, c'est ce qui donne le clavier au champ. Le
  calque des messages ne convient pas : il est `focusable: false`. La vue n'est
  rendue qu'après 560 ms au lieu de 220, le temps que la carte retourne dans le
  bouton — rendue plus tôt, la page se peindrait par-dessus l'animation.
- **Le bord vivant** (`lib/trame-bord.ts`, Three.js) : un quad plein écran, la
  lueur vient de la distance au bord, la couleur de l'angle autour du centre. Il
  part du bouton (`#trame-bouton`) et cesse de dessiner une fois replié.
- **L'IA est Groq, gratuite avec une clé par utilisateur**, chiffrée par
  `safeStorage` dans `hublink.trame.json` (refus d'enregistrer sans trousseau,
  comme `secrets.js`). Modèles en repli sur 429/413/404/503 : `gpt-oss-120b`,
  `gpt-oss-20b`, `llama-3.3-70b-versatile`, en `reasoning_effort: 'medium'` — en `low`, il
  prêtait une décision à la mauvaise personne d'un fil Slack. Réponse en JSON (`blocs`, `sources`),
  nettoyée dans `src/main/trame.js` avant d'atteindre l'interface.
- **Lecture des pages** : le texte de `main` (ou du `body`) des services **chargés**
  du compte, sans extracteur par site. Un service en veille n'a pas de page : sa
  pastille est grisée. Budget de 14 000 caractères réparti entre les pages, début
  et surtout fin de chaque page — une messagerie range ses messages récents en bas.
- La conversation vit dans le renderer, par compte, et se perd au redémarrage.
- **Le tour du matin** part seul à la première ouverture de Trame de la journée (date
  retenue dans le `localStorage` du shell), et reste en tête des suggestions. Il ne
  lit que les services qui ont des non-lus, tous clients confondus, **un appel Groq
  par client** (le quota gratuit est par minute) : le brief se construit client par
  client. Un service en veille est monté en arrière-plan par `ensureView`, puis on
  attend `did-stop-loading` + 2,5 s que la webapp dessine ses messages (plafond 15 s).

Lucas a écarté : une page qui se défait en lignes (« glauque »), le bouton en dégradé
et le nom « Hublink IA » (« too much »), le logo en # (« trop Slack »). Le logo est
la vannerie (`TrameLogo.tsx`), toujours en dégradé ; le reste du bouton est sobre.

## Les extensions passent par electron-chrome-extensions

Repris d'Escale (0.7.1), où Dashlane a coûté cher. Electron seul charge une
extension mais ne lui donne presque aucune API : la lib (`extensions.js`) fournit
`chrome.tabs`, `windows`, `contextMenus`, les popups, sur chaque session (comptes
et navigateur). L'installeur reste celui de Hublink (Store, `.crx`, dossier) et
l'activation reste **par client**. Chaque piège ci-dessous empêchait Dashlane de
remplir un champ, sans erreur :

- **`manifest.key`** : chargée en dossier, une extension prend un identifiant
  tiré du chemin. La clé du développeur, lue dans le CRX vérifié (`crx.js`, deux
  signatures exigées : développeur et Chrome Web Store), lui rend son identifiant
  du Store. `rattraperCles()` retélécharge au démarrage celles installées avant.
- **`tabs.onHighlighted`** émis à l'activation et 300 ms / 1,5 s / 4 s après chaque
  chargement (`extensions.surligner`) : Electron ne dit jamais l'onglet actif, et
  Dashlane n'analyse pas les champs d'une page qu'il croit en arrière-plan.
  L'onglet actif est annoncé par le setter de `views.current`.
- **`webRequest.onBeforeRequest`** relayé depuis l'unique écouteur réseau de la
  session (le bloqueur sur le navigateur, un écouteur neutre sur les comptes) :
  Electron 41 n'émet rien, et Dashlane ne sait plus quel cadre contient lequel.
- **`chrome.privacy`** qui répond (`preload/privacy-ext.js`) : Dashlane attendait
  sans fin `passwordSavingEnabled`.
- **`nodeIntegrationInSubFrames`** sur les vues : sans lui, le menu de Dashlane
  posé dans la page (un cadre `chrome-extension://`) n'a pas les API de la lib.
  `guest.js` s'écarte donc lui-même des cadres (`window.top !== window.self`).
- **Popups sous Windows mis à l'échelle** : `ajusterPopup` reprend taille et
  placement (Dashlane en 323 × 548 au lieu de 350 × 561 à 125 %).

**Une seule connexion Dashlane pour tous les clients.** Chaque partition a son
stockage d'extension : il fallait se connecter client par client.
`preload/stockage-ext.js` remplace `chrome.storage.local` et `.session` dans les
pages et service workers d'extension par un stockage commun tenu par le principal
(`stockage-ext.js`, `userData/extensions-stockage/<id>.json`, session en mémoire),
qui prévient tous les clients à chaque changement. Les écritures sont recopiées
dans le stockage natif de la session, que lisent les scripts de contenu.
Éprouvé : écrit dans le Dashlane d'un client, lu et signalé dans celui d'un autre.

**Le pont (`definirPont` dans `index.js`) ne ferme jamais un service ni la
fenêtre principale.** La lib l'appelle aussi quand une vue se ferme (mise en
veille) ; `BrowserWindow.fromWebContents` sur la page d'un service rend la
fenêtre principale, et la fermer faisait disparaître l'application après
quelques bascules. `fenetreExtension()` n'accepte que les fenêtres ouvertes pour
une extension. La lib l'appelle aussi sur une page **déjà détruite** : le pont
sort aussitôt (`isDestroyed`). Jusqu'à la 0.7.2, `fromWebContents` y levait une
exception dont la boîte d'erreur, modale, empêchait de quitter l'app — et donc la
mise à jour automatique de s'installer. Pour un compte, `chrome.tabs.create` ouvre une fenêtre de sa
session : la lib exige un onglet de la même session.

**`chrome.storage` émulé doit coller à Chrome au détail près** (0.7.4) : Dashlane
en dépend sans rien signaler. `getBytesInUse` renvoyait 2 (`{}`) pour une clé
absente ; Dashlane bouclait alors sans fin sur ses morceaux
`ApplicationSettings.cdata.N` (214 000 opérations en 20 s) et son popup restait
sur « taking longer than expected to load ». Il compte désormais clé + JSON de la
valeur, 0 si la clé manque. Pour isoler un tel problème : relancer sans le
stockage commun, puis tracer les opérations dans `operer`.

**Le popup se ferme quand la fenêtre principale reprend le focus, et à Échap**
(`ajusterPopup`). `maybeClose` de la lib ne le ferme que si une autre fenêtre de
Hublink prend le focus : parti vers une autre app, il restait ouvert.

**Un onglet dont la page se ferme elle-même se ferme aussi** (`window.close()`,
événement `tab-fermee-par-la-page`). Après l'email, Dashlane ouvre deux onglets :
sa page de code et `check.dashlane.com`, qui se ferme une fois la vérification
passée. Hublink gardait la vue morte à l'écran : zone blanche, page du code
cachée derrière, et l'onglet suivant levait une exception (`this.current`
sans `webContents`). `fermerVue` retire la vue de la table avant de la fermer :
si elle y est encore quand sa page meurt, c'est la page qui est partie. Rien ne
se ferme pendant la sortie de l'app (`enSortie`).

Le menu Extensions est dans le pied du panneau latéral ; son panneau vit dans le
calque. Le popup s'ancre sur le bouton qui l'ouvre (`activateClick` de la lib).

**Le bouton « Ajouter à Chrome » de la fiche installe dans Hublink** (0.7.2). Le
Store le grise hors de Chrome, et le bouton de la barre passait inaperçu : on a
cru que Dashlane ne s'installait pas. `guest.js` le réactive, le renomme
« Ajouter à Hublink » et capture son clic (`ext:install-fiche`) ; le principal
relit l'identifiant dans l'adresse du cadre qui demande, jamais dans le message.

## Contrainte structurante : la vue web est native

Une `WebContentsView` **se peint au-dessus du HTML du shell**, quoi qu'on fasse. Tout ce
qui doit survoler la page ne peut donc pas être dessiné dans la fenêtre principale.

- Les menus ont été **natifs** (`Menu.popup`) pour cette raison, jusqu'à ce que la
  fenêtre de calque permette de les dessiner en HTML (0.5.0).
- Les modales masquent la vue le temps de s'afficher (`setOverlay`).
- Les **messages et les panneaux déroulants** vivent dans une fenêtre enfant
  transparente : `src/renderer/src/Overlay.tsx`, créée à la demande dans
  `src/main/index.js`. Elle laisse passer les clics
  (`setIgnoreMouseEvents(true, { forward: true })`) et ne devient réceptive que si un
  panneau est ouvert ou si le pointeur survole un message.
- Le **plein écran d'une vidéo** n'est traité qu'à moitié : Electron agrandit la
  fenêtre, et l'en sort, tout seul, mais la vue garde la place que le shell lui
  laisse. `wirePleinEcran` lui donne l'écran entier le temps de la vidéo
  (`src/main/views.js`).

Avant la 0.4.4, dix-neuf messages étaient invisibles sans que personne ne s'en aperçoive.
**Ne jamais ajouter de notification ou de panneau flottant dans la fenêtre principale.**

## Pièges rencontrés

- **En plein écran, mesurer l'écran, pas la fenêtre.** Quand `enter-html-full-screen`
  arrive, la fenêtre est déjà agrandie mais `getContentSize()` annonce 26 px de moins
  que sa taille définitive, et plus aucun `resize` ne suit : la vue gardait une bande
  vide en bas. Les bornes de son écran (`screen.getDisplayMatching`) sont la mesure
  sûre, une fenêtre en plein écran occupant tout.
- `app.requestSingleInstanceLock()` empêche une seconde instance : pour tester sans
  fermer l'app installée, passer `--user-data-dir` (voir `demo.bat`). **Tuer l'ancienne
  instance de test avant d'en relancer une**, sinon on croit tester la nouvelle build
  alors que le verrou a simplement remonté l'ancienne fenêtre.
- `npx electron` résout parfois mal et tente de télécharger une autre version depuis le
  registre. Appeler `./node_modules/.bin/electron` directement.
- `protocol.handle` ne vaut que pour la session par défaut : chaque partition a son
  propre registre. La page d'accueil du navigateur est servie sur la session
  `persist:browser` (`src/main/startpage.js`).
- **Les permissions ont deux gestionnaires, et le synchrone décide de tout.**
  `setPermissionCheckHandler` répond aussi à `navigator.permissions.query()`, que les
  webapps interrogent avant d'afficher leurs boutons. Y refuser une permission qu'on
  compte demander crée un cercle fermé : la page se croit bloquée, n'appelle jamais
  `getUserMedia`, et `setPermissionRequestHandler` — la boîte de dialogue — ne se
  déclenche jamais. Le contrôle doit annoncer ce qui est *possible*, la demande reste
  le verrou.
- **L'agent utilisateur ne doit contenir ni le nom de l'application ni Electron.**
  `app.userAgentFallback` glisse `Hublink/x.y.z` avant `Chrome/` et parfois `Electron/…`
  après : WhatsApp répond « fonctionne avec Google Chrome 100 ou version ultérieure », et
  les portails Microsoft filtrent de la même façon. `src/main/ua.js` efface les deux. Le
  défaut est invisible en développement, où l'application se nomme « Electron ».
  **Ne pas étendre ce nettoyage à `app.userAgentFallback`** : essayé pour les
  service workers d'extension, Google refusait aussitôt toute connexion
  (« Ce navigateur ou cette application ne sont peut-être pas sécurisés »), même
  dans les onglets dont l'UA, posé vue par vue, n'avait pas changé. Mesuré avec une
  adresse inexistante : refus avec le défaut nettoyé, « compte introuvable » sans.
- `navigator.setAppBadge()` existe dans Electron mais **n'est reliée à rien**. Le relais
  vers l'application se fait dans `src/preload/guest.js`. C'est par là que Slack et Teams
  signalent leurs non-lus, plus par le titre de la page.
- Le Chrome Web Store passe par une page `consent.google.com` avant d'afficher une
  fiche : détecter l'identifiant d'extension n'importe où dans l'URL décodée, pas
  seulement en tête.
- **Un élément qui laisse passer les clics est invisible à `elementFromPoint`.** Le
  calque s'en servait pour savoir si le pointeur était sur un message : la réponse était
  toujours non, il ne devenait donc jamais réceptif, et le bouton d'un message n'a
  jamais pu être cliqué. On mesure désormais les rectangles.
- **Rien ne part vers un calque qui naît avant son `overlay:pret`.** React pose
  ses écouteurs après `did-finish-load` : un panneau ou un menu envoyé à ce
  moment-là se perdait, et le calque, rendu réceptif, avalait sans rien dessiner
  tous les clics de la fenêtre. Le calque se refermant seul après 15 s, ça arrivait
  souvent au premier clic sur Extensions (0.7.5, Mac et Windows). Les envois passent
  par `quandCalquePret`, et le calque ne prend la souris qu'une fois prêt.
- **Le shell ne voit jamais le pointeur le quitter** quand celui-ci passe sur la page :
  la vue est native, aucun événement ne lui parvient, et son dernier bouton survolé le
  reste. `src/preload/guest.js` le prévient, `index.js` répond par un `mouseLeave`.
- **Un titre de page n'est pas une source stable.** Les messageries le font clignoter
  pour attirer l'œil, les traducteurs le réécrivent à chaque frappe. La pastille ne
  redescend donc qu'après un silence, et l'historique ne se consigne qu'au calme.
- **Une `WebContentsView` ne reprend pas le clavier quand la fenêtre redevient
  active.** Chromium le lui rend, puis Electron le donne au shell. Les traducteurs
  (DeepL, Polyglot) prennent le premier plan, le rendent et envoient aussitôt Ctrl+V :
  mesuré, le collage tombait dans le shell 2 ms avant le rattrapage qu'on faisait sur
  `win.on('focus')` après un `executeJavaScript` — une course, qui passait chez l'un
  et pas chez l'autre. `index.js` retient désormais qui avait le clavier (`clavier`),
  le rend sans aller-retour, et un Ctrl+V qui atteint le shell alors que le clavier
  était à la page y est collé (`views.collerDansLaPage`). Un `webContents.focus()`
  demandé pendant la réactivation est ignoré : ne pas compter dessus seul.
  Pour tester : DeepL de bureau (Ctrl+C C sur une sélection, puis « Remplacer »).
- `navigator.clipboard.readText()` exige que la page ait le focus, en plus de la
  permission : sinon « Document is not focused », sans qu'aucune question ne soit posée.
- **`dialog.showMessageBox` sans fenêtre parente peut se poser derrière.** La page
  attend alors une réponse que personne ne voit.
- Le menu du clic droit est natif (`src/main/menucontextuel.js`), pour la même raison
  que les autres menus : une vue web se peint au-dessus du HTML du shell.
- `site/.next/` est versionné à tort (128 fichiers qui changent à chaque build). Le
  retirer du suivi reste à faire. En attendant, ne mettre en scène que les fichiers
  voulus : un `git add -A` après un `next dev` noie le commit sous une centaine
  d'artefacts.
- **`npm run dist:mac` laisse deux `Hublink.app` homonymes** dans `release/` :
  `release/mac` est la build **Intel**, `release/mac-arm64` l'Apple Silicon. Spotlight
  les indexe, LaunchServices les met dans le même panier que l'app installée — et une
  session entière a été passée à chercher une régression de performance qui n'était que
  la build Intel lancée sous Rosetta (trois renderers à 90 % de CPU, contre 1 % en
  natif). Supprimer les deux dossiers après chaque release ; les `.dmg` suffisent.
  Vérifier en cas de doute : `lipo -archs` sur le binaire du process qui tourne.
- **Ne jamais lancer l'app par `open` juste après l'avoir copiée depuis un `.dmg`.**
  Le bundle porte l'attribut de quarantaine et n'est signé qu'en ad-hoc : Gatekeeper
  répond « code has no resources but signature indicates they must be present », macOS
  affiche « Hublink est endommagé » et **le bouton par défaut de cette boîte met l'app
  à la corbeille**. Le guide du site (`/install`, `/fr/installer`, textes dans
  `site/app/guide-content.ts`) fait passer `xattr -dr com.apple.quarantine` : le clic
  droit → « Ouvrir » ne contourne plus Gatekeeper depuis macOS 15.
