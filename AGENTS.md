# AGENTS.md — EAD Backstage

## Objectif du projet
Application web installable (PWA) pour la logistique backstage du festival EAD (runs / navettes artistes, dispatch, loges).

But : remplacer la coordination fragile (Google Sheets bricolé + WhatsApp + AppSheet limité à 10 testeurs) par une app simple, fiable sur mobile, utilisable sur un réseau de festival instable.

Contexte produit et historique (à lire avant tout gros changement) : `agent_chats/analyse_app2026.md`.

## Périmètre
- **Dans ce repo (frontend PWA, statique)** : UI et logique client pour les rôles `runner`, `dispatch`, `loges` (+ vue « Moi » / carte), authentification par jeton, synchro/poll avec l’API, cache/offline, notifications push. À terme : pages desktop/admin (gestion artistes/riders/runs, impressions) et éventuellement un écran tablette cuisine (tickets/envois).
- **Hors de ce repo (backend / données)** : Google Sheets (table maître `RUNS` + référentiels), scripts Apps Script (API Web App + logique métier + déclencheurs), configuration Firebase côté serveur. Les changements de contrat API ou de schéma Sheets doivent être coordonnés avec ce backend.

## Ordre d’implémentation (validé)
L’ordre ci-dessous est volontaire : on stabilise la donnée avant d’empiler des écrans dessus. « Hiver » / « Printemps » sont des repères de dépendance, pas des dates fermes.

1. **Fondation (hiver)** : onglet `RUNS` maître (1 ligne = 1 run, `ID Run` stable), migration des runs existants, contrat API figé (`donnees`, `poll`, écritures par `ID Run`), app actuelle branchée directement sur `RUNS` (plus de `_Recap Runs` + fiches en écriture). Corriger les bugs critiques liés à cette base (IDs positionnels, `batchWrite`, runner remis à « TODO », etc.).
2. **Pages desktop/admin (préparation, tôt)** : création/édition artiste, saisie riders, dashboard runs desktop, listings imprimables (repas par artiste/jour, plaques d’immatriculation), génération des feuilles de route. Ce sont des tâches de préparation qui doivent être prêtes avant le rush.
3. **Renforts PWA terrain (printemps, près de l’événement)** : cache/offline robuste, UX runner (gros boutons, reprise réseau), mode loges/préparation, notifications push, éventuellement écran tablette cuisine.

Règle : ne pas construire d’écran ou de fonctionnalité qui dépend de runs tant que l’étape 1 n’est pas stable. Chaque étape doit rester testable sur une copie du classeur, sans pression d’événement.

## Architecture rapide
- `index.html` : shell de l’app, chargement des scripts.
- `config.js` : configuration publique (URL API Apps Script, Firebase, clé VAPID). Aucune clé privée ici (le dépôt est public).
- `app.js` : bootstrap, session (jeton en `localStorage`), appels API (`api` / poll / rafraîchir), routage par onglets selon le rôle, actions communes, notifications.
- `dispatch.js` : écran dispatch (liste des runs par jour/zone arrivées-départs, attribution runner, édition/création de run).
- `loges.js` : écran loges (mouvements arrivées/départs, fiche artiste/rider, cuisine, contacts).
- `carte.js` : carte des runners/lieux (Leaflet + OpenStreetMap, chargé à la volée).
- `sw.js` : service worker (cache des assets, stratégie réseau d’abord, pas de cache des appels Apps Script, réception des notifications).
- `manifest.webmanifest` / `icons/` : installation PWA.
- `style.css` : styles.
- `appscript/` : copie versionnée des scripts Google Apps Script à copier dans le projet Apps Script du classeur (la copie exécutée reste côté Google). Racine = backend en service (API `doPost`, dispatch, notifications) ; `code_2026/` = scripts du classeur 2026 (fiches artistes, riders, feuilles de route, dashboard des runs), toujours dans le même projet ; `runs_2027/` = prototype de l'onglet `RUNS` (pas encore installé). Voir `appscript/README.md`.
- Le déploiement Apps Script est public : pas de `doGet` / page HtmlService, et les fonctions appelées seulement par l'API se terminent par `_` (sinon appelables sans authentification via `google.script.run`).

## Audit obligatoire des scripts `appscript/`
Avant tout commit (ou ajout de fichier) dans `appscript/`, faire un **audit de confidentialité** : ce dossier est versionné et peut finir public (le dépôt front est public).
- Vérifier qu’aucun **secret** n’est en dur : mots de passe, tokens, secret de webhook (`doPost`), clés privées, comptes de service, clés API sensibles.
- Vérifier les **données personnelles** en dur (noms, téléphones, emails privés, adresses) : ne les garder que si c’est volontaire et assumé.
- Les secrets doivent vivre dans les **Script Properties** Apps Script (ou config serveur), jamais dans le code versionné.
- Les valeurs de config client déjà publiques (`config.js` : URL Web App, config Firebase, clé VAPID publique) ne sont pas des secrets privés.
- Si un secret a déjà été commité : le retirer du code **et** le révoquer/renouveler (un simple retrait ne suffit pas).

## Modèle métier (cible)
- Un **run** = une ligne de transport (artiste, sens arrivée/départ, date/heure pick-up réelle, lieux, runner, statut, pax/véhicule, notes). Identifiant stable (`ID Run`), jamais positionnel.
- Statuts (runner et dispatch ; les noms du code et du backend font foi) : « A faire » / « En Route » / « Artiste OK » / « Terminé » / « Run annulé ». L’UI runner doit rester en gros boutons.
- Le dispatch arbitre les conflits (temps de trajet à vide inclus) et l’attribution ; le runner exécute.
- Les fiches/loges consomment les runs et les riders ; pas de double saisie.
- **Où modifier les runs** : uniquement dans l’app, via le dashboard dispatch et la fiche artiste en mode ordi (écriture dans `RUNS` par `ID Run`). L’onglet `RUNS` n’est pas saisi à la main ; les fiches artistes du Google Sheet affichent les runs en lecture seule (pas de modification directe des cellules, pas de synchro dans les deux sens). Un panneau latéral Google Sheets depuis la fiche artiste est envisagé plus tard.
- **Runs partagés** (plusieurs artistes dans la même voiture) : une ligne par artiste dans `RUNS`, reliées par un identifiant de groupe.

## Conventions de travail
- Pas de framework, pas d’étape de build : fichiers JS/CSS/HTML servis tels quels (hébergement type GitHub Pages).
- UI en **français**. Deux cibles d’usage : **mobile d’abord** pour le terrain (runner/loges, gros tap targets, lisible en extérieur) ; **desktop** pour l’admin/préparation (dashboard, formulaires, listes à imprimer).
- Garder l’app robuste au réseau faible : cache des assets, dégradation gracieuse hors ligne, pas de dépendance bloquante non nécessaire.
- Ne pas mettre en cache les réponses API (le service worker l’exclut déjà) ; préserver le fonctionnement « réseau d’abord ».
- Compatibilité navigateur mobile (iOS/Android). Attention aux contraintes PWA/push (notifications iOS : iOS 16.4+ et app ajoutée à l’écran d’accueil).
- Ne jamais committer de secret privé. `config.js` ne contient que des valeurs volontairement publiques.
- Avant des éditions en masse, vérifier l’encodage UTF-8 des fichiers (textes français/accents/émojis) pour éviter le mojibake.

## Développement / vérification
- Lancer un serveur statique local à la racine (ex. `python -m http.server`) puis ouvrir `index.html`. (Ouvrir en `file://` limite le service worker.)
- Pas de suite de tests automatisés pour l’instant ; vérifier manuellement les parcours : connexion, poll/rafraîchissement, vues runner/dispatch/loges/carte, actions d’écriture, comportement hors ligne.
- Tout changement de forme des données API doit être reflété dans le rendu et testé contre une réponse réelle (ou un échantillon fidèle).

## Points d’attention
- Le contrat avec l’API Apps Script (`action` / `params` / forme de `donnees` / `version`) est implicite dans le code : le modifier casse le front.
- Les rôles pilotent les onglets/actions ; ne pas exposer d’actions non autorisées côté UI.
- Le réseau du site est mauvais : privilégier des messages d’erreur clairs, éviter les appels inutiles, et limiter les écritures conflictuelles.
- Référence fonctionnelle détaillée : `agent_chats/analyse_app2026.md`.
