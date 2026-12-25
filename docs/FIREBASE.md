# Activer le mode « duo en ligne » (Firebase)

Le mode en ligne relie deux appareils par une petite base de données temps réel, **Firebase Realtime Database**,
avec une connexion **anonyme** : aucun compte n'est demandé aux joueurs.
L'offre gratuite de Firebase (formule « Spark », sans carte bancaire) suffit largement pour jouer entre amis.

Durée : environ 10 minutes. Tant que ce n'est pas fait, le reste du site fonctionne normalement et l'écran
« En ligne » affiche « Mode en ligne non configuré ».

---

## 1. Créer le projet

1. Va sur <https://console.firebase.google.com> et connecte-toi avec un compte Google.
2. **Créer un projet**, nomme-le par exemple `ilakaka-mine`.
3. Google Analytics n'est pas nécessaire : tu peux le désactiver.

## 2. Activer la connexion anonyme

1. Menu de gauche : **Créer → Authentication → Commencer**.
2. Onglet **Mode de connexion** : choisis **Anonyme**, active-le, puis **Enregistrer**.
3. Onglet **Paramètres → Domaines autorisés** : ajoute le domaine du site, par exemple `ppaget.github.io`
   (`localhost` y est déjà, pour les essais en local).

## 3. Créer la base de données

1. Menu de gauche : **Créer → Realtime Database → Créer une base de données**.
2. Emplacement : **Belgique (europe-west1)**, le plus proche de la France et de la Suisse.
3. Choisis **Démarrer en mode verrouillé**.
4. Onglet **Règles** : remplace tout le contenu par celui du fichier [`database.rules.json`](../database.rules.json)
   de ce dépôt, puis clique sur **Publier**.

Ces règles :
- interdisent de lister les parties ou de lire quoi que ce soit sans connaître le code d'une partie ;
- n'autorisent l'écriture dans une partie qu'à ses deux joueurs ;
- empêchent un troisième joueur de prendre la place de quelqu'un.

## 4. Récupérer la configuration du site

1. Clique sur ⚙️ **Paramètres du projet**, puis, dans **Vos applications**, sur l'icône **Web** `</>`.
2. Surnom : `ilakaka-mine`. Ne coche **pas** Firebase Hosting (le site reste sur GitHub Pages). Clique sur **Enregistrer l'application**.
3. Copie l'objet `firebaseConfig` affiché. Il doit contenir une ligne `databaseURL`. Si elle manque, recopie
   l'adresse affichée en haut de la page Realtime Database (de la forme `https://….europe-west1.firebasedatabase.app`).
4. Colle-le dans [`js/firebase-config.js`](../js/firebase-config.js) :

```js
window.ILAKAKA_FIREBASE_CONFIG = {
  apiKey: "AIza…",
  authDomain: "ilakaka-mine-xxxx.firebaseapp.com",
  databaseURL: "https://ilakaka-mine-xxxx-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "ilakaka-mine-xxxx",
  appId: "1:…:web:…",
};
```

> Ces valeurs **ne sont pas secrètes** : Firebase les conçoit pour être publiques, dans le code de n'importe quel site.
> La protection vient des règles de l'étape 3 et de la connexion anonyme.

## 5. Publier

```bash
git add js/firebase-config.js
git commit -m "Active le mode en ligne"
git push
```

GitHub Pages met le site à jour en une à deux minutes.

## 6. Tester

- Le mode en ligne ne fonctionne **que depuis le site publié** (`https://…`) ou `http://localhost`, pas en ouvrant
  `index.html` en double-cliquant : le navigateur n'autorise le chiffrement (empreinte SHA-256) et la connexion Firebase que sur une page sécurisée.
- Pour jouer seul contre toi-même, utilise **deux appareils**, ou une fenêtre normale et une **fenêtre de navigation privée**.
  Deux onglets ordinaires du même navigateur partagent la même identité anonyme et seraient vus comme le même joueur.

---

## Entretien

- **Anciennes parties :** elles restent dans la base. Elles pèsent quelques kilo-octets chacune. Tu peux les supprimer
  de temps en temps depuis la console (Realtime Database → Données → `rooms`).
- **Quotas :** visibles dans la console, onglet **Utilisation**. Tarifs et limites : <https://firebase.google.com/pricing>.
- **Déployer les règles en ligne de commande (facultatif) :** le fichier `firebase.json` permet aussi
  `npx firebase-tools deploy --only database`, après `npx firebase-tools login`.

## Dépannage

| Symptôme | Cause probable |
|---|---|
| « Mode en ligne non configuré » | `js/firebase-config.js` vaut encore `null` |
| `auth/operation-not-allowed` | La connexion anonyme n'est pas activée (étape 2) |
| `permission_denied` | Les règles n'ont pas été publiées (étape 3), ou une partie ancienne a été créée avec d'autres règles |
| La partie ne se charge pas | `databaseURL` manquant ou faux dans la configuration |
| « fonctionne depuis le site publié » | Page ouverte depuis le fichier local : utilise l'adresse https |
