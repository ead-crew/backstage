# Scripts Apps Script (backend)

Copie versionnée des scripts du projet Apps Script lié au classeur. La copie exécutée reste côté Google : après une modification ici, la recopier dans Extensions > Apps Script, puis mettre à jour le déploiement (Déployer > Gérer les déploiements > nouvelle version).

- `*.gs` (racine) : backend en service de l'appli (API `doPost`, comptes, notifications, dispatch, loges, exports, géolocalisation). Les runs sont lus/écrits dans les fiches artistes.
- `code_2026/` : code historique du classeur (recaps, riders, feuilles de route, dashboards, menus), toujours en service dans le même projet Apps Script. Le webhook AppSheet `doPostAppSheet` est supprimé.
- `appsscript.json` : manifeste du projet (fuseau, service avancé Drive, accès du Web App nécessaire à `doPost`).
- `runs_2027/` : prototype de l'onglet `RUNS` maître (pas encore installé). À tester uniquement sur une copie du classeur : `Runs_Vues.gs` remplace le bloc runs des fiches par une formule, ce qui casse le backend actuel.

## Sécurité (dépôt public)

- Aucun secret dans ces fichiers. La clé du compte de service Firebase, le sel des codes, les sessions, l'ID du classeur BASE DE DONNÉES et les dossiers Drive sont dans les **Script Properties**, saisis via le menu 🚐 Dispatch.
- Aucune donnée personnelle : les runners par défaut sont « Runner 1…6 » ; les vrais noms et couleurs vivent dans l'onglet `_Runners`. Les identifiants Drive de la feuille de route artiste et son contact runner sont dans les Script Properties (menu 🚀 ADMIN EAD > ⚙️ Configurer la feuille de route).
- Le déploiement est public (« exécuter en tant que Moi, accès Tout le monde ») : **pas de `doGet` ni de page HtmlService servie par le déploiement**, et toute fonction appelée seulement par l'API se termine par `_` (sinon elle serait appelable sans authentification via `google.script.run`).
- Avant chaque commit ici : faire l'audit décrit dans `../AGENTS.md` (secrets, données personnelles).
