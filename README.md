# Orapa Mine

Version web du jeu de société **Orapa Mine** (Junghee Choi & Wanjin Gill) : retrouve la position de
5 gemmes cachées dans une mine de 10 × 8 cases en envoyant des rayons depuis le bord.

- **Solo contre le bot** : 60 mines pré-calculées, classées en 4 niveaux (Facile, Moyen, Difficile, Expert)
  selon le nombre minimum de questions nécessaires pour les déduire. ★★★ si tu fais aussi bien que le bot.
- **Duo en local** : chacun cache sa mine sur le même appareil, puis vous jouez à tour de rôle
  (règles officielles de fin de partie, égalité possible). Calcul optionnel de la difficulté de sa mine.
- **Tableau de bord** : parties, victoires, écart à l'optimum, progression, classement, historique ;
  export / import JSON pour transférer ses données d'un appareil à l'autre.
- Fonctionne sur Mac et iPhone (Safari), sans serveur ni installation. Ajout possible à l'écran d'accueil.

> **Projet de fan non officiel**, gratuit et sans but commercial. Il n'est ni affilié à, ni approuvé par
> Gameology Inc. ou Miraludo. « Orapa Mine » est une marque de ses propriétaires. Si le jeu vous plaît,
> achetez la boîte !

## Jouer

Ouvre `index.html` dans un navigateur, ou en ligne avec GitHub Pages (voir plus bas).

Pour un serveur local (facultatif) : `npm start`, puis http://localhost:8000.
Sur iPhone, sur le même Wi-Fi : http://<adresse-IP-du-Mac>:8000.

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

Les tests (`npm test`) vérifient le moteur sur les exemples du livret : le rayon I ressort rouge en I
et le rayon 15 ressort violet clair en 8.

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
css/style.css         design (thème sombre, responsive iPhone)
js/engine.js          moteur : gemmes, règles de placement, trajets des rayons, couleurs
js/solver.js          estimation de la difficulté
js/levels.js          60 mines pré-calculées (généré)
js/board.js           dessin SVG du plateau et des gemmes
js/storage.js         sauvegarde locale (joueurs, scores, progression, partie en cours)
js/app.js             écrans, modes solo et duo, tableau de bord
tools/generate-levels.js
tests/engine.test.js
```

## Publier sur GitHub Pages

```bash
cd orapa-mine
git init && git add . && git commit -m "Orapa Mine"
git branch -M main
git remote add origin https://github.com/<ton-compte>/orapa-mine.git
git push -u origin main
```

Puis sur GitHub : **Settings → Pages → Source : Deploy from a branch → main / (root)**.
Le site sera disponible à `https://<ton-compte>.github.io/orapa-mine/`.

Sur iPhone : ouvre le lien dans Safari → Partager → **Sur l'écran d'accueil** pour l'avoir comme une app.

Les scores sont stockés dans le navigateur de chaque appareil. Utilise Export / Import dans le tableau de bord
pour les transférer.

## Licence

Code sous licence [MIT](LICENSE). Le nom, les illustrations et le livret de règles du jeu original
appartiennent à leurs auteurs et éditeurs et ne sont pas inclus dans ce dépôt.
