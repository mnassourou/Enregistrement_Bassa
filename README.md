# Voix bassa

Application web installable pour qu'un locuteur du bassa enregistre des phrases, même sans connexion.
460 phrases en 11 thèmes : le pilote (40 phrases) et 10 thèmes tirés du même fichier, sans les doublons.

## Utilisation (Android)

1. Ouvrir le lien de l'application dans Chrome, avec une connexion.
2. Toucher « Installer sur ce téléphone » (ou menu ⋮ puis « Ajouter à l'écran d'accueil »).
3. Choisir un thème, toucher « Commencer » et autoriser le micro.
4. Lire le texte bassa sous le français, le corriger si besoin (« Corriger le texte bassa »), puis l'enregistrer tel qu'il est écrit.
5. À la fin de chaque thème, toucher « Préparer le fichier à envoyer », puis joindre le fichier `.zip` des Téléchargements dans WhatsApp, comme **document**.

Les enregistrements restent sur le téléphone. Ce dépôt n'en contient aucun.

## Contenu du fichier exporté

Un fichier par thème, tous au même format.

- `index.json` : la liste des phrases, leur état (`enregistre`, `passe`, `a_faire`) et le fichier audio associé.
  `bassa` est le texte d'origine, `bassaCorrige` la correction du locuteur (ou `null`), `bassaEnregistre` le texte affiché pendant la prise.
- `audio/pNNN.webm` : une prise par phrase. `NNN` est le numéro de ligne du fichier source ; `p1NNN` est la deuxième façon de dire de la ligne `NNN`.

## Modifier

- Phrases : `phrases.js`. Garder les `id` stables. `refaireAvant` marque une prise à refaire sans rien effacer.
- Après toute modification, changer `VERSION` dans `sw.js`.
- Essai local : `python3 -m http.server` puis http://localhost:8000.
- Tests : `npm install` puis `npm test`.
