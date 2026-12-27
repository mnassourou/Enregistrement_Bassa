# Voix bassa

Application web installable pour qu'un locuteur du bassa enregistre des phrases, même sans connexion.
486 phrases en 12 thèmes : le pilote (40 phrases), 10 thèmes tirés du même fichier sans les doublons, et 35 phrases conjuguées sur 6 verbes (`conjugaison-1`), dont 9 reprises de ces thèmes.
Les 26 autres sont construites : `aVerifier` affiche une demande de vérification sous le texte bassa.

## Utilisation (Android)

1. Ouvrir le lien de l'application dans Chrome, avec une connexion.
2. Toucher « Installer sur ce téléphone » (ou menu ⋮ puis « Ajouter à l'écran d'accueil »).
3. Choisir un thème, toucher « Commencer » et autoriser le micro.
4. Lire le texte bassa sous le français, modifier l'un ou l'autre si besoin (« Modifier le texte »), puis l'enregistrer tel qu'il est écrit.
   « Ajouter un mot ou une phrase » complète un thème, ou « Mes ajouts » depuis l'accueil.
5. À la fin de chaque thème, toucher « Préparer le fichier à envoyer », puis joindre le fichier `.zip` des Téléchargements dans WhatsApp, comme **document**.

Les enregistrements restent sur le téléphone. Ce dépôt n'en contient aucun.

## Contenu du fichier exporté

Un fichier par thème, tous au même format.

- `index.json` : la liste des phrases, leur état (`enregistre`, `passe`, `a_faire`) et le fichier audio associé.
  `bassa` est le texte d'origine, `bassaCorrige` la correction du locuteur (ou `null`), `bassaEnregistre` le texte affiché pendant la prise.
  `frCorrige` est la correction du français (ou `null`), `ajout` vaut `true` pour un mot ou une phrase ajouté par le locuteur (identifiant `p9…`).
- `audio/pNNN.webm` : une prise par phrase. `NNN` est le numéro de ligne du fichier source ; `p1NNN` est la deuxième façon de dire de la ligne `NNN` ; `p2SSP` est la phrase conjuguée de la série `SS` à la personne `P` (1 je … 6 ils/elles).

## Modifier

- Phrases : `phrases.js`. Garder les `id` stables. `refaireAvant` marque une prise à refaire sans rien effacer.
- Après toute modification, changer `VERSION` dans `sw.js`.
- Essai local : `python3 -m http.server` puis http://localhost:8000.
- Tests : `npm install` puis `npm test`.
