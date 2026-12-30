# AGENTS.md — EAD Backstage

## Objectif du projet
Application web installable (PWA) pour la logistique backstage du festival EAD (runs / navettes artistes, dispatch, loges).

But : remplacer la coordination fragile (Google Sheets bricolé + WhatsApp + AppSheet limité à 10 testeurs) par une app simple, fiable sur mobile, utilisable sur un réseau de festival instable.

Contexte produit et historique (à lire avant tout gros changement) : `agent_chats/analyse_app2026.md`.

## Périmètre
- **Dans ce repo (frontend PWA, statique)** : UI et logique client pour les rôles `runner`, `dispatch`, `loges` (+ vue « Moi » / carte), authentification par jeton, synchro/poll avec l’API, cache/offline, notifications push. À terme : pages desktop/admin (gestion artistes/riders/runs, impressions) et éventuellement un écran tablette cuisine (tickets/envois).
- **Hors de ce repo (backend / données)** : Firestore (base centrale, depuis 2027), Realtime Database (positions GPS), Google Sheets (une fiche par artiste + référentiels), scripts Apps Script (API Web App, synchro Sheets ↔ Firestore, notifications, exports), configuration Firebase côté serveur. Les changements de contrat API ou de schéma doivent être coordonnés avec ce backend.
- **Plan de référence 2027** : `ead_backstage_2027` (`.cursor/plans/`) et `TODO.md` §0 bis. Il remplace le modèle « onglet `RUNS` maître » décrit plus bas.

## Règles du projet 2027
- **Zéro euro** : Firebase reste sur l’offre **Spark**. Ne jamais activer Blaze (pas de Cloud Functions, pas de Cloud Storage). Les photos sont des miniatures dans Firestore.
- Quotas gratuits à respecter : Firestore 50 000 lectures / 20 000 écritures par jour (viser moins de 25 000 lectures) ; Apps Script 90 min de déclencheurs par jour.
- **Chaque rôle ne charge que ses données** (lectures Firestore limitées). Positions GPS dans Realtime Database, hors quota Firestore.
- **Hors ligne** : l’app s’ouvre et se lit sans réseau ; les écritures passent par une file d’attente et partent au retour du réseau.
- **Contacts** : WhatsApp pour tous les contacts.
- **Données de santé** : les allergies restent dans les commentaires ; elles sont à informer aux artistes et à effacer sur demande. Les positions GPS ne sont pas conservées après le festival.
- **Inventaire** = catalogue (produits des riders, repas, liste de courses), **pas de suivi de stock**. Un produit inconnu est accepté et signalé.
- **Run partagé** = un seul statut pour toute la voiture. « Artiste OK » n’envoie aucune notification.
- **Notifications** : rien avant le vendredi 23 juillet 2027 à 12 h (réglage admin). Canal : Firebase Cloud Messaging.
- **Rôles** (cumulables, vues additionnées) : `president`, `creation-rider`, `admin`, `dispatch-run`, `loges`, `cuisine`, `runner`, `media`. Le serveur refuse les actions hors rôle ; les règles Firestore refusent tout par défaut et sont testées rôle par rôle.
- **Plan de secours** : mode secours (Apps Script + fiches Sheets) activé par l’admin si Firestore est bloqué ou que le quota est atteint. Le réglage est stocké hors de Firestore.

## Synchro Google Sheets ↔ app (2027)
- Une fiche = un onglet par artiste. **Ne pas changer la structure des onglets** avant l’import du classeur 2027.
- Sheets → app : un déclencheur `onEdit` envoie la modification à Firestore. App → Sheets : après chaque écriture, Apps Script met la fiche à jour ; un passage toutes les 5 min rattrape les oublis.
- Pas de boucle : les écritures faites par un script ne relancent pas `onEdit`.
- Chaque ligne de rider et de run porte un identifiant stable (colonne masquée) : trier ou insérer une ligne ne mélange rien.
- Saisie invalide : cellule en rouge avec une note, rien n’est envoyé.
- Conflit : comparaison champ par champ ; si le même champ a changé dans l’app entre-temps, l’app gagne et la cellule est signalée.
- Suppression dans Sheets : la ligne est archivée dans Firestore, donc récupérable.
- Limite de la fiche : 51 lignes de produits et 51 runs par artiste (lignes 17 à 67).
- `RUNS`, les récaps, les dashboards et le statut des runs restent en lecture seule côté Sheets.

## Ordre d’implémentation (2027 : voir lots du plan)
Historique (décisions d’avant 2027) : l’ordre ci-dessous est volontaire : on stabilise la donnée avant d’empiler des écrans dessus. « Hiver » / « Printemps » sont des repères de dépendance, pas des dates fermes. Pour le plan 2027, les lots sont dans le plan de référence ; le lot 0 (réparations) est en cours.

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
- `bureau.js` : pages de préparation (accueil, artistes + page rider, inventaire, todo, comptes). Firestore en direct pour artistes/riders/inventaire/todos ; artistes et comptes écrits côté Apps Script (`appscript/Api_Bureau.gs`).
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
- **Où modifier les runs (2027)** : dans l’app **ou** dans la fiche artiste Google Sheets, avec synchro (voir « Synchro Google Sheets ↔ app »). Ce choix remplace l’ancienne règle « uniquement dans l’app ».
- **Runs partagés** (plusieurs artistes dans la même voiture) : un seul statut pour toute la voiture (voir « Règles du projet 2027 »). Historique : une ligne par artiste, reliées par un identifiant de groupe.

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
- Pas de suite de tests automatisés pour l’instant ; la checklist de tests manuels est dans `TESTS_MANUELS.md` (à passer après chaque lot). Elle couvre connexion, position GPS, notifications et déconnexion, recap hôtel, vues runner/dispatch/loges/carte, actions d’écriture, comportement hors ligne.
- Après une modification d’`Api_Serveur.gs` ou des scripts `appscript/`, il faut **publier une nouvelle version du déploiement Web App** : sans cela, le serveur en service ne change pas.
- Tout changement de forme des données API doit être reflété dans le rendu et testé contre une réponse réelle (ou un échantillon fidèle).

## Points d’attention
- Le contrat avec l’API Apps Script (`action` / `params` / forme de `donnees` / `version`) est implicite dans le code : le modifier casse le front.
- Les rôles pilotent les onglets/actions ; ne pas exposer d’actions non autorisées côté UI.
- Les noms d’actions envoyés par `app.js` (`api("…")`, `ecrire("…")`) doivent être **identiques** aux `case` de `appscript/Api_Serveur.gs`. Un écart renvoie « Action inconnue » sans erreur visible (cause du bug GPS du lot 0).
- Les noms d’actions sont des **chaînes** du `switch`, pas des fonctions : elles n’ont pas de `_`. La protection tient aux **fonctions**, qui doivent toutes se terminer par `_` (`geoService_`, `apiDesabonnerPush_`…) pour ne pas être appelables par `google.script.run`. Ne jamais renommer une fonction du serveur sans son `_`.
- Le réseau du site est mauvais : privilégier des messages d’erreur clairs, éviter les appels inutiles, et limiter les écritures conflictuelles.
- Référence fonctionnelle détaillée : `agent_chats/analyse_app2026.md`.


## Règles à respecter dans les chats
- Parle moi en francais

## FDR artiste en ligne
- `fdr.html` / `fdr.js` / `fdr.css` : page des artistes, coquille sans données ; `fdr_equipe.js` : côté équipe.
- `appscript/Fdr_Champs.gs` (formulaire et validation), `Fdr_Serveur.gs` (accès, données, fichiers), `Fdr_Exports.gs` (Word).
- Sessions artistes séparées des comptes ; collection `fdr/` interdite à tout client Firestore ; ne renvoyer à l'artiste que la liste blanche de `fdrFestival_`.
- Tests : `npm run test:fdr` et `npm run test:actions` (dans `firebase/`).
