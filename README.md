# Voix bassa

Application web installable pour qu'un locuteur du bassa enregistre des phrases, même sans connexion.
Le lot pilote compte 40 phrases : salutations, se présenter, la famille.

## Utilisation (Android)

1. Ouvrir le lien de l'application dans Chrome, avec une connexion.
2. Toucher « Installer sur ce téléphone » (ou menu ⋮ puis « Ajouter à l'écran d'accueil »).
3. Toucher « Commencer » et autoriser le micro.
4. Lire le texte bassa sous le français, le corriger si besoin (« Corriger le texte bassa »), puis l'enregistrer tel qu'il est écrit.
5. À la fin, toucher « Préparer le fichier à envoyer », puis joindre le fichier `.zip` des Téléchargements dans WhatsApp, comme **document**.

Les enregistrements restent sur le téléphone. Ce dépôt n'en contient aucun.

## Contenu du fichier exporté

- `index.json` : la liste des phrases, leur état (`enregistre`, `passe`, `a_faire`) et le fichier audio associé.
  `bassa` est le texte d'origine, `bassaCorrige` la correction du locuteur (ou `null`), `bassaEnregistre` le texte affiché pendant la prise.
- `audio/pNNN.webm` : une prise par phrase. `NNN` est le numéro de ligne du fichier source.

## Modifier

- Phrases : `phrases.js`. Garder les `id` stables.
- Après toute modification, changer `VERSION` dans `sw.js`.
- Essai local : `python3 -m http.server` puis http://localhost:8000.
- Tests : `npm install` puis `npm test`.
