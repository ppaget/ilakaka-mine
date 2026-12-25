# Plan : recréer Ilakaka Mine en application web

> Ilakaka Mine est une adaptation web non officielle du jeu de société _Orapa Mine_ (Junghee Choi & Wanjin Gill).
> Voir l'avertissement du [README](../README.md).

Ce document explique **comment ce projet a été construit, dans quel ordre et pourquoi**, pour la
personne qui voudrait le recréer, le modifier ou le porter ailleurs (app iOS native, autre langage…).
Chaque étape se termine par un **critère de validation** : ne passe pas à la suivante tant qu'il n'est pas rempli.

---

## 0. Objectif et contraintes

| Besoin | Choix retenu | Pourquoi |
|---|---|---|
| Mac + iPhone | Site web statique (HTML/CSS/JS), testé sous Safari/WebKit | Un seul code, aucune installation, ajout possible à l'écran d'accueil |
| Pas de serveur | Scripts classiques (pas de modules ES), `localStorage` | Fonctionne même en double-cliquant sur `index.html` (`file://`) |
| Solo contre bot | Le bot = le moteur de jeu + une mine cachée | Le moteur répond aux questions automatiquement |
| Duo local | Écran « passe l'appareil » entre chaque tour | Remplace le paravent du jeu physique |
| Niveaux de difficulté | Mines pré-calculées, classées par nombre minimum de questions | Calcul trop lourd pour être fait à la volée sur 60 mines |
| 2D | SVG | Net sur écran Retina, cliquable, facile à animer |
| Stats | `localStorage` + export/import JSON | Pas de compte ni de base de données |
| Duo en ligne | Firebase Realtime Database + connexion anonyme, chargé seulement à la demande | Fiable sur tous les réseaux, parties en différé, gratuit, le site reste statique |
| Design | Fond clair « toile », bleu saphir, 4 fluos à rôle fixe, polices libres hébergées localement | Identité forte, contraste lisible, aucun service tiers (RGPD, hors connexion) |

**Principe d'architecture :** séparer la **logique** (moteur pur, testable dans Node) de l'**affichage**.
Le jour où l'on porte le jeu en Swift, seul l'affichage est à refaire ; le moteur se traduit presque ligne à ligne.

```
engine.js  ← règles pures (aucun accès au DOM)
solver.js  ← utilise engine.js
levels.js  ← généré par tools/generate-levels.js (Node)
board.js   ← dessin SVG
storage.js ← localStorage
net.js     ← protocole du duo en ligne (utilise engine.js ; transport abstrait)
app.js     ← écrans et déroulement des parties
```

---

## 1. Lire les règles et les traduire en données

**À faire :** relire le livret et en extraire des *faits vérifiables*, pas des impressions.

Faits clés (vérifiés sur les images du livret) :
- Grille de **10 colonnes × 8 lignes** (colonnes 1–10, lignes A–H). Attention, ce n'est **pas** 10 × 9.
- 36 points d'entrée, dans le sens horaire : `1…10` en haut, `11…18` à droite, `R…I` en bas (I sous la colonne 1), `H…A` à gauche.
- Une case se nomme « ligne + colonne » : `E4` = ligne E, colonne 4.
- Version de base : 5 gemmes, 2 blanches, 1 rouge, 1 jaune et 1 bleue.
- Règle a : « les lignes de la surface doivent être visibles » ⇒ **une gemme peut tourner mais pas se retourner**.
  C'est pour ça que le parallélogramme rouge n'a pas de version miroir (les deux images du livret le montrent dans le même sens).
- Règle d : deux gemmes ne partagent jamais un côté ; elles se touchent au plus par un point.
- Règle e : aucune gemme n'est entièrement cachée. L'exemple officiel montre qu'il suffit qu'une gemme
  soit vue **depuis au moins un** point du bord, pas depuis les quatre côtés.

**Représenter une case.** Chaque case est vide, pleine (`"P"`) ou une demi-case triangulaire,
nommée par le **coin de son angle droit** : `"NO"`, `"NE"`, `"SE"`, `"SO"`.
Une gemme est un petit tableau 2D de ces valeurs :

```js
const parallelogrammeRouge = [["SE", "P", "NO"]];
const petitTriangleJaune   = [["NE", "P"], [null, "NE"]];
const grandTriangle        = [["NE", "P", "P", "NO"], [null, "NE", "NO", null]]; // blanc ET bleu
const losangeBlanc         = [["SE", "SO"], ["NE", "NO"]];
```

**Validation :** dessine chaque gemme sur papier à partir de son tableau ; elle doit correspondre au livret.

---

## 2. La physique du rayon (le cœur du jeu)

Un rayon est une **position** `(r, c)` et une **direction**. Sur écran, l'axe vertical est inversé :
Nord = `(0, -1)`, Sud = `(0, +1)`.

Quand le rayon entre dans une case, il n'y a que trois cas :
1. **Case vide** : il continue tout droit.
2. **Il arrive sur une face plate** (case pleine, ou un des deux côtés droits du triangle) : **demi-tour**.
3. **Il arrive sur l'hypoténuse** : **virage à 90°**, comme sur un miroir.

Règle de calcul : le rayon qui va vers `d` entre par le côté opposé à `d`.
Si ce côté fait partie des côtés pleins de la case, c'est un demi-tour ; sinon on applique le miroir :
- `NO` et `SE` sont des miroirs `/` : E→N, N→E, O→S, S→O
- `NE` et `SO` sont des miroirs `\` : E→S, S→E, O→N, N→O

Table de référence pour `SE` (côtés pleins : bas et droite) : E→N, O→E (demi-tour), N→S (demi-tour), S→O.

**Couleur :** l'ensemble des couleurs touchées (ordre et doublons sans importance, comme un `set` Python).
Clé = lettres triées : `B` bleu, `J` jaune, `R` rouge, `W` blanc.

| Clé | Couleur | Clé | Couleur |
|---|---|---|---|
| (vide) | incolore | `JR` | orange |
| `W` `R` `J` `B` | blanc, rouge, jaune, bleu | `BJ` | vert |
| `RW` | rose | `BR` | violet |
| `JW` | jaune clair | `BJR` | noir |
| `BW` | bleu clair | `BRW` | violet clair |
| `BJW` | vert clair | `JRW` | orange clair (déduit, non illustré) |
| `BJRW` | gris | | |

**Validation (tests automatiques, `tests/engine.test.js`) :**
- Sur le plateau d'exemple du livret, le rayon **I** ressort **rouge en I** et le rayon **15** ressort **violet clair en 8**.
- **Réversibilité :** sur 200 grilles aléatoires, un rayon renvoyé depuis son point de sortie revient à son point d'entrée avec la même couleur. Ce test attrape presque toutes les erreurs de table de réflexion.

---

## 3. Placement et validation d'une mine

- `buildGrid(layout)` : place les gemmes (`[orientation, ligne, colonne]` chacune) et détecte le débordement et le chevauchement.
  Deux demi-cases dans la même case = interdit (elles partageraient la diagonale).
- Adjacence : deux cases voisines de gemmes différentes dont les côtés en contact sont tous deux pleins = interdit.
- Visibilité : pour chacune des 36 entrées, on avance tout droit jusqu'à la première case occupée ; chaque gemme doit être « vue » au moins une fois.
- Orientations : on génère les 4 rotations de 90° et on supprime les doublons (losange : 1, parallélogramme : 2, triangles : 4).
- `randomLayout()` : place les grandes pièces d'abord, avec un nombre d'essais limité et un nouveau départ en cas d'échec.

**Validation :** l'exemple du livret est valide ; le cas « d. » du livret (losange collé au parallélogramme) est refusé.

---

## 4. Le calcul de difficulté

**Définition :** difficulté = nombre minimum de questions pour que la mine cachée soit la **seule** compatible avec les réponses.

**Problème :** il existe environ 10¹¹ dispositions, impossible de toutes les énumérer.

**Solution retenue (`js/solver.js`) :**
1. Construire un **échantillon d'alternatives dangereuses** : chaque gemme seule déplacée ou tournée, toutes les paires de
   petits déplacements (1 case), des paires et triplets aléatoires proches ou lointains, l'échange des deux grands
   triangles (même forme, couleurs différentes) et des dispositions aléatoires.
2. Pour chaque alternative, noter quels rayons la **distinguent** de la vraie mine (réponse différente).
3. Chercher le **plus petit ensemble de rayons** qui élimine toutes les alternatives, ce qui est un problème de couverture d'ensemble :
   algorithme glouton, puis recherche exacte en profondeur avec un budget de nœuds.
4. **Raffinement contre-exemple :** chercher activement des dispositions qui donnent les mêmes réponses sur les rayons
   choisis ; s'il y en a, les ajouter et recommencer. Sans cette étape, l'estimation était trop basse d'une question dans environ 7 % des cas.
5. Les alternatives qu'aucun rayon ne distingue ajoutent des questions de case (« Qu'y a-t-il en … ? »).

Seuils : Facile ≤ 3 · Moyen 4 · Difficile 5 · Expert ≥ 6 (calibrés sur la répartition de 450 mines aléatoires).

**Validation :** relancer le calcul avec un échantillon 4× plus grand ; le résultat doit rester identique dans au moins 95 % des cas.
Coût : environ 0,2 s par mine en réglage normal (calcul en direct du mode duo), environ 0,6 s en réglage intensif (génération des niveaux).

---

## 5. Générer les niveaux

`tools/generate-levels.js` tire des mines aléatoires (graine fixe, donc reproductible), calcule leur difficulté en réglage intensif,
les range par niveau et écrit 15 mines par niveau dans `js/levels.js`, sous forme de script classique et non de JSON,
pour que ça marche en `file://`.

**Validation :** `npm run levels` produit 60 mines ; chaque niveau en contient 15.

---

## 6. L'affichage du plateau (SVG)

- viewBox avec une marge de 1,85 case autour de la grille pour les étiquettes et les pastilles de réponses numérotées.
- Gemmes : un polygone par case, dégradé par couleur et trait plus foncé, ce qui fait apparaître les « lignes de surface » comme dans le livret.
- Une couche de rectangles transparents au-dessus de tout reçoit les clics (`data-cell="r,c"`), avec délégation d'événements sur le `<svg>`.
- Fantôme semi-transparent au survol (Mac), rouge si la position enfreint une règle.
- Rayons révélés : `polyline` animée via `stroke-dashoffset`.

**Pièges rencontrés :**
- Un filtre SVG (`feGaussianBlur`) sur une ligne parfaitement droite ne s'affiche pas : sa boîte englobante a une largeur nulle.
  Il faut utiliser `filterUnits="userSpaceOnUse"` avec une région explicite.
- Sur iPhone, une barre d'outils en `flex-wrap` comprime la palette de gemmes en colonne.
  Il faut forcer la palette sur sa propre ligne (`flex-basis: 100%`) sous 600 px.
- `touch-action: manipulation` évite le zoom au double-tap sur iOS.

---

## 7. Les écrans et le déroulement

- **Routeur minimal :** une `<section>` par écran, et une seule visible à la fois.
- **État de partie `G` sérialisable :** il est sauvegardé dans `localStorage` à chaque action, ce qui permet de reprendre une partie.
  L'état d'interface (gemme sélectionnée, survol…) est séparé et non sauvegardé.
- **Confirmation avant chaque question :** il faut toucher deux fois le point d'entrée, ou « Envoyer ».
  Une question coûte un point, donc on évite les erreurs de doigt.
- **Solo :** deux propositions (adapté de la règle à 3 joueurs et plus). Étoiles : ★★★ si le nombre de questions est ≤ à l'optimum, ★★ jusqu'à +2, ★ sinon.
- **Duo :** placement J1, écran de passage, placement J2, écran de passage, puis tours alternés (une question par tour).
  Fin officielle : une proposition fausse fait perdre ; si le premier joueur trouve, le second a un dernier tour (égalité possible).
- **Clavier sur Mac :** `1`–`5`, `R`, `Suppr`, `Entrée`, `Échap`.

---

## 8. Tableau de bord

- Indicateurs : parties, victoires, questions par victoire **solo**, écart à l'optimum **solo uniquement**
  (une victoire en duo par erreur de l'adversaire fausserait la moyenne), progression et étoiles.
- Graphique : une barre par partie (questions posées) et un trait pour l'optimum du bot ; une seule couleur, une légende et une infobulle au survol.
- Tableaux : par difficulté, classement des joueurs, historique.
- Export/import JSON avec fusion, pour passer d'un appareil à l'autre.

---

## 9. Tests

| Niveau | Outil | Ce qui est vérifié |
|---|---|---|
| Moteur | `npm test` (Node) | Réflexions, orientations, exemples du livret, règles de placement, réversibilité, solveur |
| Protocole en ligne | `npm test` (Node, faux backend en mémoire) | Parties complètes à deux clients, fins de partie, abandon, reconnexion, mines jamais envoyées, détection de triche |
| Bout en bout | Playwright + WebKit (moteur de Safari), formats Mac et iPhone 13 | Partie solo gagnée et perdue, duo complet, égalité, reprise après rechargement, tableau de bord, absence d'erreurs JavaScript |
| Bout en bout en ligne | Playwright + WebKit, deux onglets, faux backend injecté (`add_init_script`), site servi sur `http://127.0.0.1` | Création, lien d'invitation, placement simultané, questions répondues par l'autre appareil, dernier tour, vérification, enregistrement |
| Visuel | Captures d'écran relues à l'œil | Mise en page sur mobile, rayons, pastilles |

Pour Playwright, l'installer dans un environnement virtuel jetable :
`python3 -m venv venv && venv/bin/pip install playwright && venv/bin/playwright install webkit`.

---

## 10. Le duo en ligne

### Choix du transport

| Option | Verdict |
|---|---|
| Pair à pair (WebRTC / PeerJS) | Écarté : échoue sur certains réseaux (4G), pas de parties en différé |
| **Firebase Realtime Database + Auth anonyme** | **Retenu** : fiable, reconnexion, différé, gratuit, aucune infrastructure à maintenir |
| Serveur Node + WebSocket | Écarté : à héberger et entretenir |

Le SDK Firebase (version « compat », qui fonctionne en scripts classiques) n'est **chargé qu'à l'ouverture de l'écran
« En ligne »**. Le reste du site ne dépend donc d'aucun service externe et marche hors connexion.
Le transport est **abstrait** dans `net.js` (`init`, `get`, `update`, `push`, `subscribe`, `onConnected`,
`onDisconnectUpdate`, `timestamp`). Firebase en est une implémentation, `tests/fake-backend.js` une autre.

### Protocole : « chaque appareil est le maître du jeu de sa propre mine »

C'est le principe du jeu physique (le paravent), transposé :
1. **Création :** `rooms/<CODE>` avec `status: waiting` et le joueur `p0`. Code de 6 caractères sans caractères ambigus (pas de 0/O, 1/I/L).
2. **Arrivée :** le second joueur écrit `players/p1`, `status: placing` et tire au sort `first`.
3. **Engagement :** chacun publie `hash = SHA-256(JSON(mine) + ":" + sel)` et `ready: true`.
   La mine et le sel restent dans le `localStorage` de l'appareil, une clé par partie.
4. **Jeu :** le joueur dont c'est le tour ajoute un coup dans `moves/` (`beam`, `cell` ou `propose`).
   L'appareil adverse calcule la réponse avec **sa** mine, l'écrit dans `moves/<id>/answer` et prend le tour (`turn`).
   C'est aussi lui qui juge une proposition et applique les règles de fin de partie.
5. **Fin :** `status: over` et `result: { winner, reason }`. Chaque appareil publie alors sa mine et son sel (`reveal`).
6. **Vérification :** chaque appareil recalcule l'empreinte de la mine adverse, sa validité et **toutes** les réponses reçues.

Conséquence : la base ne contient jamais une mine pendant la partie, et toute triche (réponse fausse, mine déplacée)
est détectée à la fin. Seule limite : un joueur peut refuser de révéler sa mine, et la vérification reste alors « en attente ».

### Sécurité (`database.rules.json`)

- Pas de lecture à la racine : impossible de lister les parties, il faut connaître le code.
- Création d'une partie uniquement si elle n'existe pas et si le créateur est `p0`.
- `p1` ne peut être pris qu'une fois, et seulement par soi-même.
- Les autres champs ne sont modifiables que par les deux joueurs. Dans les règles, on utilise `newData.parent()…`
  plutôt que `root…` pour que l'arrivée de `p1` (écriture multi-chemins) soit acceptée en une seule opération.

### Pièges rencontrés

- **Deux onglets, une seule clé de stockage :** deux onglets qui réécrivent le même objet JSON s'écrasent mutuellement.
  Solution : une clé `localStorage` par partie, et relire la sauvegarde juste avant chaque écriture.
- **Portée des variables dans un module UMD :** à l'intérieur de la fabrique, `root` n'existe pas. Il faut utiliser `globalThis`.
- **Transactions Realtime Database :** elles sont appelées d'abord avec une valeur locale `null`. On les évite en lisant la partie avant d'écrire.
- **Contexte sécurisé obligatoire :** `crypto.subtle` (SHA-256) et Firebase Auth exigent https ou localhost.
  Le mode en ligne est donc désactivé avec un message clair quand la page est ouverte en `file://`.
- **Même navigateur = même identité anonyme :** pour tester seul, utiliser deux appareils ou une fenêtre de navigation privée.

### Ordre de construction

1. `net.js` avec le transport abstrait, puis `tests/fake-backend.js` et `tests/net.test.js` (le protocole entièrement testé dans Node).
2. Les écrans « En ligne » et « salle d'attente » ; réutiliser l'écran de placement et l'écran de partie avec un nouveau `G.kind = "net"`.
3. Test bout en bout à deux onglets avec le faux backend.
4. Seulement ensuite : le projet Firebase réel (`docs/FIREBASE.md`).

---

## 10 bis. Identité visuelle et nom

- **Nom propre au projet** (« Ilakaka Mine ») plutôt que celui du jeu original, qui peut être une marque.
  Le jeu original est crédité comme source d'inspiration dans le README et le pied de page.
- **Variables CSS** pour toute la palette (`--paper`, `--ink`, `--sapphire…`, `--f-yellow`, `--f-green`, `--f-pink`, `--f-blue`) :
  changer d'identité visuelle revient à modifier ce bloc et quelques couleurs du plateau dans `board.js`.
- **Un rôle par couleur fluo** (action, réussite, erreur, sélection), jamais utilisée pour du texte sur fond clair (contraste insuffisant).
- **Couleurs des gemmes et des rayons figées** : elles font partie des règles (mélange des couleurs), le thème ne les touche pas.
- **Polices au format woff2 dans `assets/fonts/`**, avec leur licence OFL : pas de Google Fonts (données envoyées à un tiers, et pas de hors-ligne).
- **Changer le nom des clés `localStorage`** casse les sauvegardes existantes : prévoir une migration (lire l'ancienne clé, la recopier, la supprimer).
- **Piège de test :** avec `text-transform: uppercase`, Playwright/WebKit renvoie le texte en capitales dans `inner_text()` :
  comparer sans tenir compte de la casse.

---

## 11. Ordre de construction recommandé

1. Moteur : tables de réflexion, puis `trace()`, puis tests sur le livret. **Ne rien dessiner avant que ces tests passent.**
2. Placement et validation, avec tests.
3. Solveur et vérification de stabilité.
4. Génération des niveaux (en arrière-plan, plusieurs minutes).
5. Rendu SVG du plateau.
6. Mode solo (le plus simple : un seul prospecteur).
7. Mode duo (placement, passage d'appareil, tours, fin de partie).
8. Sauvegarde, puis tableau de bord.
9. Règles, icônes, finitions mobiles.
10. Tests WebKit bout en bout, puis publication.
11. Duo en ligne (section 10), puis configuration Firebase.

## 12. Pistes d'amélioration

- Extensions du livret : diamant transparent (réfléchit sans colorer) et corps noir (absorbe le rayon).
- Bot qui joue aussi (course contre le bot sur deux mines).
- Indices : afficher les dispositions encore compatibles avec les réponses obtenues.
- Synchronisation des scores entre appareils : Firebase est maintenant en place, il suffirait d'y enregistrer le tableau de bord par joueur.
- Notifications « à toi de jouer » quand l'app est fermée (Web Push, possible sur iPhone pour un site ajouté à l'écran d'accueil).
- Nettoyage automatique des vieilles parties (fonction planifiée Firebase, qui demande l'offre payante, ou nettoyage manuel).
- App iOS native : porter `engine.js` et `solver.js` en Swift, refaire l'affichage en SwiftUI.
