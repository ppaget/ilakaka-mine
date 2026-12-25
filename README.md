# Ilakaka Mine

Jeu de déduction pour navigateur, **inspiré du jeu de société _Orapa Mine_** de Junghee Choi & Wanjin Gill.
Retrouve la position de 5 gemmes cachées dans une mine de 10 × 8 cases en envoyant des rayons depuis le bord.

Le nom vient d'**Ilakaka**, à Madagascar, l'un des plus grands gisements de saphirs au monde :
c'est pour cela que le bleu saphir domine l'interface.

- **Solo contre le bot** : 60 mines pré-calculées, classées en 4 niveaux (Facile, Moyen, Difficile, Expert)
  selon le nombre minimum de questions nécessaires pour les déduire. ★★★ si tu fais aussi bien que le bot.
- **Duo en local** : chacun cache sa mine sur le même appareil, puis vous jouez à tour de rôle
  (règles officielles de fin de partie, égalité possible). Calcul optionnel de la difficulté de sa mine.
- **Duo en ligne** : chacun sur son appareil, en direct ou en différé. On partage un code ou un lien ;
  chaque mine reste sur l'appareil de son propriétaire et une empreinte chiffrée prouve à la fin que personne n'a triché.
- **Tableau de bord** : parties, victoires, écart à l'optimum, progression, classement, historique ;
  export / import JSON pour transférer ses données d'un appareil à l'autre.
- Fonctionne sur Mac et iPhone (Safari), sans installation. Ajout possible à l'écran d'accueil.
  Solo et duo local fonctionnent même hors connexion ; seul le duo en ligne utilise un service externe (Firebase).

**Jouer en ligne :** <https://ppaget.github.io/ilakaka-mine/>

## ⚠️ Avertissement : projet de fan non officiel

- **Ilakaka Mine est un hommage non officiel, gratuit et sans but commercial** au jeu de société
  _Orapa Mine_, créé par **Junghee Choi & Wanjin Gill** et édité par **Gameology** (et **Miraludo** pour l'édition française).
- Ce projet n'est **ni affilié à, ni approuvé, ni soutenu** par les auteurs ou les éditeurs d'_Orapa Mine_.
  « Orapa Mine » est le nom et, le cas échéant, la marque de ses propriétaires ; il n'est cité ici que pour indiquer la source d'inspiration.
- **Ce dépôt ne contient aucun élément du jeu original** : ni illustrations, ni logo, ni texte ou PDF du livret de règles.
  Le code, les visuels (dessinés en SVG), les textes et les règles résumées ont été écrits de zéro.
- Les **mécaniques** (grille, rayons, mélange des couleurs, formes des gemmes) reprennent celles du jeu original.
  Une mécanique de jeu en tant que telle n'est en principe pas protégée par le droit d'auteur, mais **ce n'est pas un avis juridique**
  et l'appréciation peut varier selon les pays.
- **Ayants droit :** si vous êtes l'auteur ou l'éditeur d'_Orapa Mine_ et que ce projet vous pose problème,
  ouvrez une issue sur ce dépôt : il sera modifié ou retiré rapidement.
- Si le jeu vous plaît, **achetez la boîte** : _Orapa Mine_ est bien plus beau sur une table, avec ses vraies pièces.

La direction artistique (toile brute, étiquettes noires cousues, ombres dures, fluo) s'inspire librement de l'esthétique
« industrielle recyclée » ; elle n'utilise aucun nom, logo ni police d'une marque existante.

## Jouer

Ouvre `index.html` dans un navigateur, ou en ligne avec GitHub Pages (voir plus bas).

Pour un serveur local (facultatif) : `npm start`, puis http://localhost:8000.
Sur iPhone, sur le même Wi-Fi : http://<adresse-IP-du-Mac>:8000.

## Duo en ligne

1. **Créer une partie** : l'écran affiche un code de 6 caractères et un lien (`…/#rejoindre=CODE`) à envoyer.
   Sur iPhone, le bouton « Partager… » ouvre la feuille de partage (Messages, WhatsApp…).
2. **Rejoindre** : ouvrir le lien, ou taper le code dans l'écran « En ligne ».
3. Chacun place sa mine sur son appareil (calcul de difficulté facultatif), puis la partie commence.
   Le premier joueur est tiré au sort.
4. Une question par tour. La partie peut durer plusieurs jours : chacun la rouvre quand il veut depuis
   « Mes parties en ligne ». La page indique si l'adversaire est en ligne, et affiche « À toi de jouer » dans l'onglet.
5. Fin de partie selon les règles officielles (proposition fausse = défaite, dernier tour pour égaliser), ou abandon.

**Pourquoi on ne peut pas tricher :**
- **Ta mine ne quitte jamais ton appareil pendant la partie.** Quand l'adversaire tire un rayon, c'est ton appareil
  qui calcule la réponse et l'envoie. Personne ne peut lire ta mine dans la base de données.
- **Au début**, chaque appareil publie une empreinte SHA-256 de sa mine (avec un sel aléatoire secret).
- **À la fin**, les mines sont révélées. Chaque appareil vérifie que la mine adverse correspond à l'empreinte et
  recalcule toutes les réponses reçues. Une réponse truquée ou une mine déplacée en cours de partie est signalée
  « ⚠️ Incohérences détectées », et la partie est marquée ⚠️ dans le tableau de bord.

Pour activer le mode en ligne sur ta propre copie du site, suis le guide : [`docs/FIREBASE.md`](docs/FIREBASE.md)
(gratuit, environ 10 minutes). Sans configuration, le reste du site fonctionne et l'écran « En ligne » l'indique.

## Règles implémentées (livret officiel)

| Gemme | Forme |
|---|---|
| Grand triangle blanc | triangle rectangle isocèle, hypoténuse de 4 cases |
| Losange blanc | carré posé sur la pointe (2 × 2 cases) |
| Parallélogramme rouge | `SE · P · NO` (1 × 3) |
| Petit triangle jaune | triangle rectangle de côté 2 |
| Grand triangle bleu | même forme que le grand triangle blanc |

- Les gemmes tournent mais **ne se retournent pas** (règle a : les lignes doivent rester visibles).
- Elles ne peuvent se toucher que par un coin (règle d) et aucune n'est entièrement cachée (règle e).
- Le rayon tourne de 90° sur un côté penché et fait demi-tour sur un côté droit.
- Couleurs : rose, jaune clair, bleu clair, orange, vert, violet, noir, violet clair, vert clair, gris…
  (« orange clair », rouge + jaune + blanc, n'est pas illustré dans le livret et a été déduit).
- Deux types de questions : un rayon, ou « Qu'y a-t-il en E4 ? ».

## Tests

`npm test` lance deux séries de tests :
- **le moteur** (`tests/engine.test.js`) : exemples du livret (le rayon I ressort rouge en I, le rayon 15 ressort
  violet clair en 8), règles de placement, réversibilité des rayons, solveur ;
- **le protocole en ligne** (`tests/net.test.js`) : deux joueurs simulés avec un faux backend en mémoire
  (`tests/fake-backend.js`) jouent des parties complètes (victoire, égalité, dernier tour raté, proposition fausse,
  abandon, reconnexion) ; on vérifie aussi que les mines ne sont jamais envoyées et que les tricheries sont détectées.

Les parcours complets dans le navigateur ont été testés avec Playwright + WebKit (le moteur de Safari), aux formats
Mac et iPhone, y compris une partie en ligne entre deux onglets reliés par le faux backend.

## Difficulté

Il existe environ 10¹¹ dispositions possibles. Le solveur (`js/solver.js`) construit donc un échantillon
des alternatives « dangereuses » (gemmes légèrement déplacées ou tournées, deux grands triangles échangés,
dispositions aléatoires) et cherche le plus petit ensemble de rayons qui les élimine toutes : algorithme glouton,
recherche exacte bornée, puis recherche active de contre-exemples. Les alternatives qu'aucun rayon ne distingue
ajoutent des questions de case. C'est une estimation très fiable, pas une preuve mathématique.

Niveaux : Facile ≤ 3 questions · Moyen 4 · Difficile 5 · Expert ≥ 6.
Pour régénérer les mines : `npm run levels` (environ 5 minutes).

## Structure

Le plan de construction détaillé (étapes, choix, pièges rencontrés) se trouve dans [`docs/PLAN.md`](docs/PLAN.md).


```
index.html            écrans de l'application
css/style.css         design (fond clair, bleu saphir, accents fluo, responsive iPhone)
assets/fonts/         polices Barlow Condensed et JetBrains Mono (licence SIL OFL 1.1)
js/engine.js          moteur : gemmes, règles de placement, trajets des rayons, couleurs
js/solver.js          estimation de la difficulté
js/levels.js          60 mines pré-calculées (généré)
js/board.js           dessin SVG du plateau et des gemmes
js/storage.js         sauvegarde locale (joueurs, scores, progression, partie en cours)
js/net.js             protocole du duo en ligne (empreintes, réponses, vérification) + connexion Firebase
js/firebase-config.js configuration Firebase (null = mode en ligne désactivé)
js/app.js             écrans, modes solo, duo local et en ligne, tableau de bord
database.rules.json   règles de sécurité de la base Firebase
firebase.json         pour déployer les règles avec l'outil Firebase (facultatif)
docs/PLAN.md          plan de construction détaillé
docs/FIREBASE.md      activer le mode en ligne
tools/generate-levels.js
tests/engine.test.js  tests du moteur
tests/net.test.js     tests du protocole en ligne
tests/fake-backend.js faux backend (tests uniquement, jamais chargé par le site)
```

## Publier sur GitHub Pages

Le site officiel est publié depuis la branche `main` de ce dépôt. Pour le mettre à jour :

```bash
git add -A && git commit -m "ce qui a changé" && git push
```

Pour publier ta propre copie : fork du dépôt, puis **Settings → Pages → Source : Deploy from a branch → main / (root)**.
Elle sera disponible à `https://<ton-compte>.github.io/ilakaka-mine/`. Pour le mode en ligne, crée ton propre projet
Firebase ([`docs/FIREBASE.md`](docs/FIREBASE.md)).

Sur iPhone : ouvre le lien dans Safari → Partager → **Sur l'écran d'accueil** pour l'avoir comme une app.

Les scores sont stockés dans le navigateur de chaque appareil (les parties en ligne y compris).
Utilise Export / Import dans le tableau de bord pour les transférer.

## Design

- **Couleurs :** toile claire `#ecebe6`, encre `#0c0e14`, bleu saphir `#1747e6` / `#0b2c9a` / `#0b1650`.
  Les fluos ont chacun un rôle fixe : **jaune** `#e4ff1a` = action principale, **vert** `#2cff8f` = réussite / à toi,
  **rose** `#ff3ea5` = erreur / danger, **bleu** `#18d8ff` = sélection. Les fluos ne servent jamais de couleur de texte sur fond clair.
- **Polices :** titres en **Barlow Condensed** (capitales condensées façon étiquette). Le texte courant est en **SF Mono**
  sur Mac et iPhone (la police système d'Apple, celle du Terminal) et en **JetBrains Mono** ailleurs. Les polices sont
  hébergées dans le dépôt : pas d'appel à Google Fonts, le site marche hors connexion.
- **Gemmes :** leurs couleurs (blanc, rouge, jaune, bleu) sont celles des règles et ne changent pas.

## Licence

- **Code :** licence [MIT](LICENSE).
- **Polices :** Barlow Condensed (© The Barlow Project Authors) et JetBrains Mono (© The JetBrains Mono Project Authors),
  sous [SIL Open Font License 1.1](assets/fonts/) ; les licences sont jointes dans `assets/fonts/`.
- **Jeu original :** le nom _Orapa Mine_, ses illustrations et son livret de règles appartiennent à leurs auteurs et éditeurs ;
  ils ne sont pas inclus dans ce dépôt et ne sont pas couverts par la licence MIT (voir l'avertissement plus haut).
