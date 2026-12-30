# TODO — EAD Backstage

Backlog pour implémenter l’app du festival. Basé sur `agent_chats/analyse_app2026.md` et l’état actuel du repo (bilan du 21/12/2026).

Légende : `[FRONT]` = ce repo (PWA) · `[BACK]` = hors repo (Google Sheets / Apps Script / Firebase) · `[DECISION]` = à trancher · `[REPO]` = organisation du dépôt.
`[x]` = fait · **(existe)** = déjà en place dans l’app actuelle (modèle « fiches artistes »), à rebrancher sur `RUNS` si ce modèle est retenu.

État actuel : la PWA est déjà fonctionnelle (runner, dispatch, loges, carte, « Moi », notifications Firebase, exports). Elle s’appuie sur le backend `prototype_2027/dispatch_web/` (fiches artistes + `key`/`etag`/`sheet`), pas encore sur `RUNS`.

## 0. Décisions
- [x] [DECISION] **Source de vérité des runs** : ~~modèle « onglet `RUNS` maître » (1 ligne = 1 run, `ID Run` stable) + fiches artistes en lecture seule~~ **Remplacée le 22/12/2026 par la base Firestore** (voir §0 bis). Le prototype est dans `prototype_2027/archive_table_RUNS/` : renommer le dossier (ce n’est plus une archive).
- [x] [DECISION] **Où modifier les runs** : ~~dans l’**application** uniquement, fiches artistes en lecture seule~~ **Remplacée le 22/12/2026** : runs, riders et infos artiste se modifient dans l’app **ou** dans la fiche artiste Google Sheets, avec synchro (voir §0 bis).
- [x] [DECISION] **Périmètre “hiver” vs “printemps”** : ordre validé (voir `AGENTS.md` § Ordre d’implémentation) : (1) fondation `RUNS` + app branchée dessus, (2) pages desktop/admin de préparation, (3) renforts PWA terrain (cache/offline, UX runner/loges, push, cuisine).
- [x] [DECISION] **Authentification** : on garde le système actuel (code personnel aléatoire à 6 chiffres, stocké haché + salé, limite d’essais, jeton de session). La règle « mot de passe = nom de famille » est abandonnée (devinable, expose les données personnelles).
- [x] [DECISION] **Noms des statuts** : ceux du code et du backend font foi : `A faire` / `En Route` / `Artiste OK` / `Terminé` / `Run annulé`.
- [x] [DECISION] **Runs partagés (même voiture, plusieurs artistes)** : dans `RUNS`, une ligne par artiste, reliées par un identifiant de groupe (remplace « 🔗 Lier » qui copie le run dans une autre fiche).
- [x] [DECISION] **Dépôt de référence** : `backstage/` est le dépôt déployé ; `prototype_2027/app_github/` est une ancienne copie.
- [x] [DECISION] **Notifications** : de fait, Firebase/FCM est déjà implémenté (activation, test, abonnement). À confirmer comme canal retenu ; CallMeBot individuel en secours éventuel. WhatsApp groupe auto = non retenu. **Tranché (§0 bis) : Firebase Cloud Messaging retenu ; WhatsApp groupe auto non retenu (27/12/2026).**
- [x] [DECISION] **Géolocalisation / “Artiste à bord”** : le partage de position existe déjà (opt-in via « Commencer mon service », envoi toutes les 2 min, mode conduite). Reste à décider : calcul ETA Maps + notification crew au passage en `Artiste OK`, qui reçoit quoi. Aujourd’hui la carte est visible par tous les rôles connectés : à confirmer. **Tranché (27/12/2026) : pas d'ETA Maps (« Artiste OK » n'envoie rien, voir §0 bis) ; alerte d'arrivée à 1 km faite au lot 5 ; carte visible par tous les rôles connectés.**
- [x] [DECISION] **Fiches artistes** : garder des fiches par onglet ou passer à une fiche unique avec menu déroulant (les deux compatibles avec la vue `RUNS`). **Tranché (§0 bis) : une fiche = un onglet Google Sheets par artiste.**
- [x] [DECISION] **Rôles et vues** (à implémenter, voir §1 et §8). Vue par rôle : **Tranché (§0 bis) : 8 rôles, vues additionnées, implémentés (`ONGLETS` dans `app.js`, `Api_Roles.gs`).**
  - `loges` : Riders, Carte, Moi ;
  - `runner` : Mes runs, Carte, Moi ;
  - `dispatch-run` : Dispatch ;
  - `creation-rider` : page de création rider / artiste ;
  - `admin` : toutes les vues.
  Un utilisateur peut avoir plusieurs rôles : la vue est l’**union** des vues de ses rôles.
  Précisions validées :
  - le rôle actuel `dispatch` = `dispatch-run` ;
  - « Riders » = l’accès aux riders de l’onglet Loges actuel ;
  - la **carte** est visible de tous les rôles sauf `creation-rider` (à confirmer pour `dispatch-run`, supposé oui) ;
  - `creation-rider` est un rôle à part, avec un onglet dédié pour créer un artiste et lancer ses riders de façon plus ergonomique que dans l’onglet Riders.
  Reste à préciser : la vue « Moi » pour `creation-rider` (supposée oui).
- [ ] [DECISION] **Cuisine “tickets” (type resto)** : valider le besoin réel (qui crée le ticket, qui le voit, quel contenu : artiste/loge/heure/plat/quantité/note). Confirmer le matériel (tablette en cuisine ? écran partagé ?) et le niveau de temps réel requis. À traiter comme module optionnel si matériel dispo.

## 0 bis. Décisions 2027 (plan v2, après grilling, 22/12/2026)

Plan de référence : `ead_backstage_2027` (`.cursor/plans/`). Les lots ci-dessous remplacent les lots « hiver / printemps » de `AGENTS.md`.

**Règles du projet**
- [x] [DECISION] **Zéro euro, aucune carte bancaire.** Firebase reste sur l’offre Spark. Si un quota est dépassé, le service se bloque mais ne facture rien. Ne jamais activer Blaze (donc pas de Cloud Functions ni de Cloud Storage : les photos sont des miniatures dans Firestore).
- [x] [DECISION] **Rapide et léger** : pas de framework, pas d’étape de build, chaque écran chargé à la demande.
- [x] [DECISION] **Réseau inégal** : l’app s’ouvre et se lit sans réseau ; les écritures attendent en file et partent au retour du réseau.
- [x] [DECISION] **WhatsApp** pour tous les contacts (aucun appel ou message automatique dans un groupe : non réalisable gratuitement).
- [x] [DECISION] **Dépôt** : on garde `backstage/` et on le fait évoluer. L’app actuelle reste en service jusqu’à la validation de la nouvelle.
- [x] [DECISION] **Dates clés** : festival vendredi 23 et samedi 24 juillet 2027 ; runs attribués le jeudi 22 juillet ; notifications à partir du vendredi 23 juillet à 12 h ; tests réels début juillet ; gel des nouveautés le 9 juillet.

**Données**
- [x] [DECISION] **Firestore est la base centrale** (remplace l’onglet `RUNS` maître). Collections : `artistes`, `contacts` (téléphones et emails séparés pour limiter les accès), `riders`, `runs`, `inventaire`, `lieux`, `runners`, `todos`, `photos`, `reglages`, `journal`.
- [x] [DECISION] **Modification à deux endroits** : riders, runs et infos artiste se modifient dans l’app **ou** dans la fiche artiste Google Sheets (remplace « lecture seule »). Synchro détaillée dans `AGENTS.md`.
- [x] [DECISION] **Une fiche = un onglet Google Sheets par artiste**, comme aujourd’hui.
- [x] [DECISION] **Import 2027** : la saisie a déjà commencé dans une copie du classeur 2026. Ne pas changer la structure des onglets avant l’import. Ne garder qu’un seul projet Apps Script actif (les déclencheurs ne se copient pas avec le script).
- [x] [DECISION] **Conservation** : tout est conservé après le festival, sauf les positions GPS. Les allergies sont des données de santé : informer les artistes et pouvoir les effacer sur demande.

**Riders et inventaire**
- [x] [DECISION] **Inventaire = catalogue** (produits des riders, repas compris, et liste de courses). **Pas de suivi de stock.**
- [x] [DECISION] Un produit absent de l’inventaire est accepté et signalé, puis ajouté par creation-rider ou admin. Renommer un produit le met à jour dans les riders.
- [x] [DECISION] **Repas** : saisie comme aujourd’hui (produit, quantité, commentaire), comptés pour le jour du show. **Allergies** : restent dans les commentaires.

**Runs**
- [x] [DECISION] **Un run partagé a un seul statut** pour toute la voiture.
- [x] [DECISION] **Statuts** : le runner appuie sur « En Route ». « Artiste OK » et « Terminé » passent tout seuls avec le GPS, avec un bouton « Annuler » (lot 4). Les artistes venus sans run sont gérés hors de l’app.

**Notifications** (rien avant le vendredi 23 juillet à 12 h)
- [x] [DECISION] **Runner** : run attribué, modifié, annulé, et rappel 15 min avant le pick-up.
- [x] [DECISION] **Arrivée d’un artiste** : loges, cuisine, media, dispatch-run et admin.
- [x] [DECISION] **Run annulé** : admin, en plus du runner concerné.
- [x] [DECISION] « Artiste OK » **n’envoie aucune notification**. Les notifications de changement de statut envoyées au dispatch sont supprimées.
- [x] [DECISION] Canal retenu : **Firebase Cloud Messaging** (remplace les points « à confirmer » ci-dessus).

**Rôles** (un compte peut cumuler plusieurs rôles ; les vues s’additionnent ; accès ouverts dès la création du compte)
- [x] [DECISION] `president` (accueil, artistes et contacts, riders, FDR, exports) · `creation-rider` (accueil, artistes, riders, runs, inventaire, todo, exports) · `admin` (tout, plus comptes, réglages, partage WhatsApp) · `dispatch-run` (dispatch, création et modification des runs, attribution, récap FDR, carte) · `loges` (riders en modification complète, préparation, arrivées, carte) · `cuisine` (nouveau : repas du jour, commentaires, heures d’arrivée, case « préparé » commune avec loges) · `runner` (mes runs, mode conduite, carte) · `media` (artistes arrivés, sans aucun contact).
- [x] [DECISION] La timeline et « Moi » sont visibles par tous.

**Sécurité**
- [x] [DECISION] Apps Script vérifie le code à 6 chiffres puis délivre un jeton Firebase contenant les rôles. Les règles Firestore refusent tout par défaut et sont testées rôle par rôle (le dépôt est public).

**Plan de secours pendant le festival**
- [x] [DECISION] **Niveau 1** : téléphone sans réseau, données gardées, modifications envoyées au retour du réseau.
- [x] [DECISION] **Niveau 2** : Firestore bloqué ou quota atteint → l’admin active le « Mode secours » pour tout le monde ; l’app passe par Apps Script et les fiches Sheets. Réglage stocké hors de Firestore. Retour à la normale : fiches Sheets recopiées dans Firestore avant de rouvrir l’écriture ; conflits comparés champ par champ, le plus récent gagne.
- [x] [DECISION] **Niveau 3** : plus de réseau ou Google en panne → listings papier et groupe WhatsApp ou téléphone.

**Limites gratuites à surveiller**
- Firestore : 50 000 lectures et 20 000 écritures par jour. Objectif : moins de 25 000 lectures (à mesurer au lot 1).
- Apps Script : 90 min de déclencheurs par jour (passage toutes les 5 min visé à moins de 10 s).
- Realtime Database (positions GPS) : 10 Go par mois, 100 connexions simultanées.

**Hors portée gratuite** : message automatique dans un groupe WhatsApp ; appel WhatsApp en un clic (le lien ouvre la conversation seulement) ; GPS téléphone verrouillé ou sur une autre app (OwnTracks après 2027).

## Lot 0 — réparer et sécuriser l’existant (code et déploiement faits ; tests sur appareils reportés)

- [x] [FRONT/BACK] **Bug GPS** : les actions envoyées par `app.js` (`geoService`, `geoPause`, `geoPosition`) ne correspondaient pas au `switch` de `Api_Serveur.gs` (qui attendait `…_`) : « Action inconnue » à chaque clic. Corrigé dans `appscript/Api_Serveur.gs`. **À vérifier après publication d’une nouvelle version du déploiement** (la version réellement déployée n’a pas été vérifiée).
- [x] [FRONT/BACK] **Notifications à la déconnexion** : `ead_push` n’était pas effacé, donc le compte suivant n’était jamais réabonné et recevait ou non les alertes du précédent. Corrigé : `app.js` efface `ead_push` et envoie le jeton au serveur avec `deconnexion` ; `Api_Notifs.gs` retire le jeton de tous les comptes, et l’abonnement retire le jeton des autres comptes (cas hors réseau).
- [x] [BACK] **Faute `CONFIG.SHECA_PROD`** dans `appscript/code_2026/Code.gs` : remplacée par `CONFIG.SHEET_RECAP_PROD`. Le récap hôtel n’était jamais mis à jour. Ajout d’un `String(...)` pour que `.split` ne plante pas sur une cellule non textuelle.
- [x] [REPO] Décisions reportées dans `TODO.md` (§0 bis) et `AGENTS.md`. Checklist de tests manuels : `TESTS_MANUELS.md`.
- [x] [DATA] **Gare de Nantes** : adresse côté sud. Code corrigé (`Dispatch_Config.gs`, `runs_2027/Runs_Config.gs`) avec les coordonnées de la Gare Sud (`47.2159774, -1.5420802`), et valeur mise dans l’onglet `_Lieux` du classeur. Les durées de `_Trajets` restent à relire lors des tests.
- [x] [REPO] `prototype_2027/app_github/` marqué comme obsolète (`README.md` ajouté dans le dossier, rien supprimé).
- [x] [DEPLOIEMENT] Projet Apps Script recopié et nouvelle version du déploiement publiée.
- [ ] [TEST] Tests sur appareils (checklist `TESTS_MANUELS.md`) : reportés, à faire plus tard.

## Lot 1 — fondations Firestore (clos le 22/12/2026)

- [x] [BACK] Base Firestore, règles de sécurité par défaut « tout refusé », testées rôle par rôle sur l’émulateur (`firebase/tests/rules.test.mjs`).
- [x] [BACK] 8 rôles (`appscript/Api_Roles.gs`, alias `dispatch` → `dispatch-run`), connexion par code à 6 chiffres puis jeton Firebase délivré par Apps Script (`Api_Jeton.gs`).
- [x] [FRONT] `donnees.js` : lecture en direct, cache hors ligne, écritures en file d’attente, déconnexion refusée tant qu’une écriture attend.
- [x] [DATA] Import du classeur 2027 dans Firestore (`Import_Firestore.gs`, aperçu puis exécution, propriété `IMPORT_AUTORISE` retirée après usage) : 31 artistes, 81 runs, 11 runners, 13 lieux. Riders et photos non importés (lot suivant).
- [x] [FRONT] Runs du runner lus dans Firestore (écoute en direct, cache hors ligne) : statuts écrits dans Firestore puis reportés dans la fiche, boutons WhatsApp (message et appel) par artiste. Le réglage de test `ead_test_firestore` est retiré (23/12/2026) ; repli sur l'API tant que Firestore ne répond pas et pendant le mode secours.
- [x] [DECISION] On reste sur Firestore pour le moment (23/12/2026) ; on réévaluera plus tard avec la mesure des lectures (compteur dans Moi).
- [x] [DECISION] Tous les runners lisent les contacts des artistes (téléphone et email, via `contacts/`). L’app n’affiche que le téléphone. Risque connu : les emails restent lisibles par un client Firestore direct.
- [x] [TEST] Confirmé sur appareil (23/12/2026) : règles publiées dans la console, bouton WhatsApp, déconnexion hors ligne. Reste : retirer le réglage de test avant la bascule en production (lot 2 ou 4).
- [x] [CONFIG] `API_URL` dans `config.js` pointe sur le déploiement de production (confirmé le 23/12/2026).
- [ ] [TEST] Mesurer les quotas Firestore sur une journée simulée (objectif : moins de 25 000 lectures par jour) : reporté, décision de rester sur Firestore prise le 23/12/2026. Compteur de lectures dans Moi ; à refaire quand les riders seront migrés.
- [x] [DATA] Anciennes sous-collections `runs/{id}/contact` supprimées (script `Nettoyage_Firestore.gs`, 23/12/2026).

Synchro Sheet ↔ Firestore : **codée, à valider sur une copie du classeur** (`appscript/Sync_Logique.gs`, `appscript/Sync_Serveur.gs`, tests `npm run test:sync` dans `firebase/`).
- [x] [SYNC] Fiche → Firestore par **file d'attente** : une modification de cellule est seulement notée (`syncMarquerModification_` via `dispOnEdit`, sans verrou ni appel réseau) ; l'envoi se fait en lot, un traitement à la fois (`syncTraiterFile_`), ~3 s après la dernière modification ou par le déclencheur d'une minute (`syncPasseriodique`). Remplace la synchro immédiate sous verrou, qui échouait avec « Quelqu'un d'autre enregistre en ce moment ». Un élément en échec est repris 8 fois puis noté dans `_Journal`.
- [x] [SYNC] Firestore → fiche : immédiat depuis l'app (`synchroRun`) et passage toutes les 5 min (même déclencheur). Menu « Installer le déclencheur de synchro » (l'installation complète est longue).
- [x] [SYNC] Identifiants stables : run (colonne V, `{idArtiste}-R001`), produit (colonne J masquée, `{idArtiste}-P001`).
- [x] [SYNC] Conflit champ par champ : l'appli gagne, la cellule est signalée (fond rouge + note).
- [x] [SYNC] Anciens écrivains de `code_2026` désactivés (`syncRecapRunsVersFiches`, `gererModifRecapVersFiche`, remise du runner à « TODO » à chaque modification d'heure).
- [x] [SYNC] Règles Firestore : le runner peut poser `aSynchroniserSheet` (test ajouté).
- [x] [TEST] Validé sur la copie du classeur (23/12/2026) : aller-retour, conflit, suppression archivée, produit ajouté dans la fiche, run dupliqué. Pas encore exécuté contre Google Sheets ni Firestore réels.
- [x] [SYNC] Pax en texte libre (« 2 », « 2+1 », « 3 + chauffeur ») : affiché tel quel, colonne P au format texte dans la fiche. Le nombre de places est la somme des nombres trouvés (`dispNombrePax_`, testé).
- [ ] [TODO] Synchro des infos artiste (fiche ↔ Firestore) : à faire plus tard ; décider d'abord quels champs sont modifiables depuis la fiche.
- [ ] [TODO] Tests de bout en bout sur la copie : appli → fiche (statut runner, produit), conflits appli/fiche sur un même champ.
- [ ] [TODO] Limite connue : suppression d'un produit dans l'appli sans marqueur (la fiche peut le faire revenir).
- [x] [DECISION] Limite de 51 lignes par artiste : non contrôlée, jugée sans risque (23/12/2026).
- [x] [SYNC] Suppression dans la fiche : produit et run sont copiés dans la collection `archives` (racine de Firestore) avant d'être supprimés ; un run effacé en entier (colonne V comprise) est retrouvé en comparant avec Firestore.

- [x] [SECOURS] **Mode secours** (23/12/2026) : `Secours_Serveur.gs` (réglage dans les propriétés du script, activation et retour par l'admin, file de synchro en pause, retour = fiches recopiées dans Firestore puis écritures rouvertes, alerte aux admins), `Api_Serveur.gs` (actions `secours`, `secoursActiver`, `secoursDesactiver`, `secoursSignaler` ; riders refusés en secours, toute écriture refusée pendant le retour), app (bandeau, bloc admin dans Moi, détection quota/panne via `Donnees.surErreur`). Testé par l'admin sur la copie. Reste : l'exercice de panne réelle (lot 6), masquer inventaire et todo en secours (lot 2).

Reporté au lot 2 : remplacement des `key` / `etag` / `sheet` dans `dispatch.js`, `loges.js` et `app.js`. **Toujours reporté** : le lot 2 n'y a pas touché (il ajoute des pages, il ne migre pas dispatch ni loges).

## Lot 2 — préparation sur ordinateur (23/12/2026, à tester sur la copie du classeur)

- [x] [LOT2] `bureau.js` : onglets **Accueil**, **Artistes** (liste, recherche, jour, création, fiche), **Inventaire**, **Todo**, **Comptes** (rôles : voir `ONGLETS` dans `app.js`). Les écoutes Firestore ne démarrent qu'à l'ouverture de la page.
- [x] [LOT2] **Création / modification d'artiste** : `artisteEnregistrer` (`Api_Bureau.gs`) copie l'onglet modèle (`_TEMPLATE ARTISTE`, sinon la première fiche), remplit les cellules, écrit `artistes` et `contacts` dans Firestore. Champ `pays` (drapeau) : **dans Firestore seulement** (pas de cellule dans la fiche, structure inchangée). ⚠️ `importFirestoreExecuter` remplace le document entier : un réimport efface `pays`. À traiter avant de réimporter (lot 3 ou ajout d'une cellule).
- [x] [LOT2] **Page rider** : ajout avec recherche dans l'inventaire, quantités rapides (+/−, puces), fusion si le produit existe déjà, copie d'un autre artiste sans effacer, limite 51 lignes (alerte dès 45). Écriture dans `riders/{id}` (`champsMaj` par champ), puis `riderSynchroniser` pour la fiche ; le passage de 5 min rattrape. Création de run depuis la page (`ajouterRun`).
- [x] [LOT2] **Inventaire** : ajout, renommage (`inventaireRenommer` : catalogue + tous les riders), archivage, liste de courses, import des listes déroulantes (`inventaireImporter`, à lancer une fois), recherche des produits « hors inventaire » (lecture de tous les riders, à la demande).
- [x] [LOT2] **Todo** commune (collection `todos`). **Comptes** : `comptesListe` / `compteEnregistrer` / `compteNouveauCode` (onglet `_Comptes App`, code affiché une fois, lien WhatsApp prérempli).
- [x] [LOT2] **Heures en 24 h** : `heureCourte` en `h23`, champs d'heure du dispatch en texte `HH:MM` (`data-h24`, formatage automatique) au lieu de `type="time"` (qui affiche AM/PM selon le téléphone).
- [x] [LOT2] **Mode secours** : inventaire et todo indisponibles, artistes et riders en lecture seule (API), comptes inchangés.
- [ ] [LOT2] **À tester** : création d'artiste sur la copie (modèle, listes déroulantes, récaps), renommage d'un produit présent dans plusieurs riders, deux personnes qui modifient le même rider en même temps (écriture du tableau entier : la dernière gagne), quota de lectures de l'inventaire complet (mesurer dans Moi).
- [x] [LOT2] Envoi du code par WhatsApp (fait).
- [x] [LOT2] **Accueil par rôle** : bloc « Riders » (président, création rider, admin) : nombre de riders remplis / vides / proches de la limite (≥ 45 lignes), avec accès direct à la fiche de l'artiste. Écoute de `riders` (une lecture par rider à l'ouverture de l'accueil, puis seulement les changements) : à mesurer dans Moi. Indisponible en mode secours.

## Lot 3 — dispatch, FDR et exports (clos le 27/12/2026, validé par l'admin)

- [x] [LOT3] **Dispatch compact** : vue téléphone/tablette (un bloc par artiste, runs chronologiques), tableau complet à partir de 1024 px. Vraie date des départs (jour du pick-up de chaque run) dans la colonne Départ et sur les cartes.
- [x] [LOT3] **Vol ou train** : numéro écrit au début du commentaire du run (« Vol AF1234 », « Train 6201 »), sans changer la structure des fiches ; champs dédiés dans le panneau du dispatch, lien (FlightAware / recherche retards SNCF) dans le dispatch, **Mes runs** et la FDR. Règle de détection identique dans `dispatch.js`, `app.js` et `Exports_Fdr.gs`. Plus tard : vraie colonne après l'import.
- [x] [LOT3] **Récap FDR** de l'artiste (bouton « 📄 FDR » du dispatch) : texte bilingue FR/EN à copier + génération du document.
- [x] [LOT3] **FDR bilingue** générée par le code (`Exports_Fdr.gs`, sans modèle Google Doc) : planning, runs, hôtel, repas, invités, contacts. Un artiste, un jour ou tous ; une page par artiste. Actions `recapFdr`, `exportFdr`, `exportRiders`.
- [x] [LOT3] **Riders papier** par catégorie (matériel compris) avec cases ☐/☑ ; **page Exports** (onglet 🖨️) : FDR, riders, repas, plaques. Le bloc « Documents à imprimer » de Moi renvoie vers cet onglet.
- [x] [LOT3] **Fiche artiste** : modification d'un run (clic sur le run : horaires, lieux, personnes, statut, runner, commentaire).
- ⚠️ Déploiement : `Exports_Fdr.gs` et `Api_Serveur.gs` à publier dans Apps Script, puis nouvelle version du Web App.

### Exports déjà en place (lot 2)

- [x] [BACK/DATA] **Immatriculations : cellule L11 de chaque fiche** (`CELL_IMMAT`), format `AA-123-BB (type ou commentaire); CC-456-DD (type)` (points-virgules, parenthèses facultatives). Page Artistes : une ligne plaque + type par véhicule, bouton « ➕ Ajouter une autre immat ». Export « 🚗 Immatriculations » : une page par jour de show (colonnes Plaque, Type / commentaire, Artiste / équipe) ; les runners de `_Runners` sortent sur chaque jour même sans plaque d'artiste. Plus de colonne conducteur ni de jours par véhicule. ⚠️ Le champ `immat` n'est dans Firestore qu'après un enregistrement depuis l'app ou un réimport (`importFirestoreExecuter` efface `pays`). À tester : nouvelle fiche (L11 vidée à la copie du modèle), export avec et sans plaques.
- [x] [BACK] Export « 🍽️ Repas par jour » : vérifié sur le classeur de test (PDF et Google Doc créés). Correction `expTitre_` (erreur « reading 'setHeading' ») dans `Exports_Serveur.gs`.

## Audit sécurité du 28/12/2026 — correctifs P0 (code fait ; à republier : règles Firestore + Apps Script)

- [x] [BACK] **Journal Firestore** : plus aucune écriture client (`journal` en `create, update, delete: false`) ; seul Apps Script (compte de service) écrit, ce qui supprime le risque d'épuisement du quota d'écritures par un compte.
- [x] [BACK] **Connexion** : un inconnu ne peut plus enfermer dehors les vrais utilisateurs. Appareil déjà connu du compte = compteur d'essais à part ; appareils inconnus = un compteur partagé par compte (5 essais / 10 min, comme avant). Identifiant d'appareil aléatoire (`ead_appareil`), empreinte seule côté serveur, 5 appareils par compte, oubliés quand un nouveau code est généré. Limite connue : un nouvel appareil peut être gêné par un tiers qui spamme le nom ; l'admin peut régénérer le code.
- [x] [BACK/FRONT] **Média** : uniquement l'écran « Arrivées » et les notifications d'arrivée. Plus de lecture Firestore (ni `artistes`, `lieux`, `reglages`), plus de timeline, de carte ni de liste de présence, `donnees` vide (ni runners ni téléphones). Règles et tests mis à jour.
- [x] [BACK] **Contacts** : cuisine (et média) ne reçoivent plus téléphones et infos de contact des artistes ni les téléphones du crew via `donnees` ; FDR, récap FDR et texte des runs réservés à loges, dispatch-run, creation-rider, president, admin (capacités `contacts` et `fdr` dans `Api_Roles.gs`).
- [x] [BACK] **Statut de run par un runner** : valeurs contrôlées par les règles (4 statuts, jamais « Run annulé », signature = son propre nom, types des indicateurs, un run annulé ne se rouvre pas) et par l'API de secours. Cuisine : ne peut plus ajouter ou retirer un produit d'un rider (la comparaison produit par produit reste impossible dans les règles : limite connue).

## Audit sécurité du 28/12/2026 — correctifs P1 (code fait ; à republier : Apps Script + front)

- [x] [BACK/FRONT] **Sessions (n°6)** : 3 jours glissants (renouvelées à l'usage, une écriture par jour au plus), 10 jours maximum depuis la connexion. Action admin `sessionsRevoquer` (bouton « Déconnecter » par compte et « Déconnecter tout le monde » dans Comptes, la session de l'admin est gardée) ; un nouveau code ferme aussi les sessions du compte. **CSP** ajoutée dans `index.html` (scripts `self` + gstatic, pas de script en ligne, `connect-src` limité à Apps Script/Google/OSM). ⚠️ À tester sur appareil : connexion, Firestore, notifications, carte, photos ; une source bloquée apparaît dans la console du navigateur. SRI des SDK Firebase non fait (héberger les SDK dans `vendor/` règlerait aussi le premier lancement hors ligne : voir P2).
- [x] [FRONT] **Purge à la déconnexion (n°7)** : toutes les clés `ead_*` sont effacées (cache carte, lieux, arrivées, onglets…), sauf `ead_appareil` et `ead_dernier_nom`.
- [x] [BACK/FRONT] **Carte (n°8)** : réservée à admin, dispatch-run, loges et runners (plus cuisine, président, création rider, média). Affichage de la visibilité/consentement : volontairement non fait (décision du 28/12).
- [x] [BACK/FRONT] **Notifications (n°9)** : case « Notifications discrètes » dans Moi (texte neutre sur l'écran verrouillé, détail dans l'appli) ; test de notification limité à un test toutes les 30 s par compte.
- [x] [BACK] **API (n°10)** : plafond de 120 requêtes par minute et par session ; journal d'audit dans l'onglet `_Journal` (comptes, codes, sessions, création d'artiste, inventaire, exports de données personnelles). Pas encore d'écran de consultation : lecture dans le classeur.
- [x] [BACK] **Exports Drive (n°11)** : fichiers du dossier Exports mis à la corbeille après 30 jours (propriété `EXP_CONSERVATION_JOURS` pour changer ; ménage une fois par jour à l'occasion d'un export, ou `exportsPurgerAnciens` à lancer à la main). À vérifier à la main : le dossier Exports ne doit être partagé avec personne par lien.
- [ ] [CONFIG] **Clés (n°12), à faire dans les consoles (impossible depuis le code)** : restreindre la clé API Firebase (Google Cloud > Identifiants) aux domaines GitHub Pages de l'appli et aux API Firebase/FCM/Identity Toolkit ; vérifier que `FIREBASE_SA_JSON` et la clé FCM ne sont que dans les Script Properties ; prévoir leur rotation après le festival et ne pas les copier avec le script.
- Limite connue : `terrain.test.mjs` (2 tests de statuts automatiques) échoue indépendamment de ces changements (terrain.js non modifié) : à regarder.

## Audit sécurité du 28/12/2026 — correctifs P2 (code fait ; à republier : Apps Script + front)

- [x] [BACK] **Quotas (n°13)** : ménage des sessions au plus toutes les 10 min ; index « jeton push -> compte » (plus de lecture de toutes les propriétés à chaque abonnement/déconnexion) ; états de service de la carte mis en cache 20 s (vidé à chaque début/fin de service ou pause).
- [x] [BACK/FRONT] **Verrou (n°14)** : si une écriture est refusée parce que le verrou est pris (`occupe: true`), l'appli renvoie la même requête jusqu'à 3 fois avec le message « Serveur occupé, nouvel essai… ».
- [x] [FRONT] **SDK Firebase hébergés (n°15)** : `vendor/firebase/` (10.12.2) ; CSP `script-src 'self'` sans gstatic ; l'appli démarre hors ligne dès la première visite. Mise à jour d'un SDK : remplacer les 4 fichiers, bumper `CACHE` dans `sw.js`. SRI sans objet (fichiers du même domaine).
- [x] [FRONT] **Service worker (n°16)** : retombée sur `index.html` uniquement pour les navigations (un script/image manquant ne reçoit plus du HTML) ; plus de rechargement automatique : bandeau « Nouvelle version disponible — Recharger ».
- [x] [FRONT/TEST] **Dette (n°17)** : `urlSure()` filtre les schémas des `href` (https, tel, sms, mailto, whatsapp ; le reste devient `#`) ; test `npm run test:actions` qui vérifie que chaque action appelée par l'appli existe dans le routeur `Api_Serveur.gs`.

## Audit du 28/12/2026 — améliorations organisateur et UX (code fait ; front seul, pas d'Apps Script)

- [x] [FRONT] **Panneau « À traiter » (dispatch)** : runs sans runner (pick-up dans moins de 3 h ou passé), runner « pas parti » 10 min après le pick-up, conflits/alertes des 12 prochaines heures, vols/trains des 4 prochaines heures avec lien de vérification. Un tap ouvre le run, « Attribuer » ouvre le choix du runner. Non fait : « runner sans position depuis X min » (la position n'est pas dans les données du dispatch).
- [x] [FRONT] **Retards de vol/train** : pas de source gratuite fiable, donc pas d'alerte automatique ; à la place, boutons « +15 min / +30 min / +1 h » dans l'édition d'un run (décale pick-up et drop-off, passe au jour suivant après minuit) ; Enregistrer prévient le runner (« Run modifié »).
- [x] [FRONT] **Repli papier** : bouton « 🖨️ Planning » dans le dispatch : tout le festival ou le jour filtré, une page A4 paysage par jour, case à cocher, liste des runners avec téléphone. Construit depuis les données déjà chargées (marche hors ligne) ; à réimprimer si le planning change.
- [x] [FRONT] **File d'envois visible** : pastille « 📤 N envois en attente » / « 📵 Hors ligne » en haut (écritures Firestore non confirmées). Limite : n'affiche que les envois de la session en cours.
- [x] [FRONT] **Erreurs qui restent** : une erreur reste affichée jusqu'au ✕ (taille 44 px) et n'est plus écrasée par un message de succès ; « Réessayer » sur un envoi API raté et sur un statut non enregistré.

## 1. Fondations données & API (bloquant)
- [x] [BACK] Créer le modèle `RUNS` maître (ID stable `RUN-0001`, date/heure pick-up réelle, drop-off auto, lieux/artiste/runner/statut en listes déroulantes strictes, pax, véhicule, notes, **ID de groupe** pour les runs partagés). Prototype : `prototype_2027/archive_table_RUNS/`. **Abandonné : remplacé par Firestore (§0 bis, 27/12/2026).**
- [x] [BACK] Ajouter les colonnes calculées utiles : « ⚠️ Alertes » (runner manquant, conflit + trajet à vide, indispo, dépassement places, champ manquant) et « 💡 Runners dispo ». **Abandonné : remplacé par Firestore (§0 bis, 27/12/2026).**
- [x] [BACK] Règle métier : **changer une heure ne remet jamais le runner à vide** ; conflit = alerte, pas effacement. **Fait au lot 1 : l'ancienne remise à « TODO » a été désactivée dans `code_2026`.**
- [x] [BACK] Fiches artistes : bloc runs alimenté par formule depuis `RUNS` (lecture seule, plus de synchro fragile). **Abandonné : remplacé par Firestore (§0 bis, 27/12/2026).**
- [x] [BACK] Importer/convertir les runs 2026 vers `RUNS` (dates réelles, revue manuelle des cas “après minuit”). **Abandonné : remplacé par Firestore (§0 bis, 27/12/2026).** Import 2027 fait dans Firestore (lot 1).
- [ ] [BACK] Matrice `_Trajets` (durées) + remplissage via Google Maps ; fuseau classeur/script = Europe/Paris.
- [x] [BACK] API Web App Apps Script (`Api_Serveur.gs` : `doPost` avec marqueur `ead-runs`, jeton de session obligatoire hors `connexion`, droits contrôlés par rôle côté serveur).
- [x] [FRONT/BACK] **Rôles multiples et vues par rôle** : aligner les rôles sur la matrice de §0 (`loges`, `runner`, `dispatch-run`, `creation-rider`, `admin`) ; le front calcule l’union des vues (`ONGLETS` dans `app.js` : aujourd’hui seulement `runner`, `dispatch`, `loges`, avec carte et moi pour tous) ; le serveur refuse les actions hors rôle (`Api_Comptes.gs`, `Api_Serveur.gs`). Mettre à jour la colonne Rôles de `_Comptes App` et l’affichage « Moi ». **Fait (lot 1 et 2) : 8 rôles, union des vues, contrôle côté serveur.**
- [x] [BACK] Documenter le contrat API (forme de `donnees`, champs run, rôles, codes erreur) et le faire évoluer vers des écritures par `ID Run`. **Abandonné : remplacé par Firestore (§0 bis, 27/12/2026).** Le contrat actuel est dans le code (`Api_Serveur.gs`).
- [x] [FRONT] **Migration du front vers `RUNS`** (si retenu) — refonte, pas un simple alignement : **Abandonné : remplacé par Firestore (§0 bis, 27/12/2026).**
  - remplacer `key` / `etag` / `sheet` / `artistes[]` par `ID Run` (+ ID de groupe) dans `statut`, `enregistrerRun`, `ajouterRun` ;
  - supprimer la valeur spéciale `"TODO"` pour « runner à attribuer » (`dispatch.js`, `loges.js`) au profit d’un champ vide ;
  - remplacer « 🔗 Lier » (copie dans une autre fiche) par l’ajout d’un artiste au groupe ;
  - jour du run = date réelle de pick-up (plus de `jour` « auto », plus de `jourFestival` à 6 h côté front si le serveur fournit la date) ;
  - mettre à jour les libellés (« Enregistré dans la fiche », « Ce run n’existe plus dans la fiche »…).

## 2. Écran Runner (terrain, priorité haute)
- [x] [FRONT] Vue « Mes runs » : prochain run, « Ensuite », « Terminés et annulés », heure, artiste, pax, lieux, commentaire, statut **(existe)**.
- [x] [FRONT] Gros boutons d’étapes `En Route` / `Artiste OK` / `Terminé` **(existe)**.
- [x] [FRONT] Service / pause / fin de service, mode conduite (écran allumé, position continue) **(existe)**.
- [x] [FRONT] Contact artiste cliquable (WhatsApp) dans la carte runner (lot 3), **photo et drapeau** (artiste non français) à côté du nom (lot 4 : `terrain.js`, actions `artisteRunner` dans `Api_Terrain.gs`). ⚠️ Le pays vient de Firestore (`artistes.pays`) : vide tant que l’artiste n’a pas été enregistré depuis l’app avec un pays.
- [x] [FRONT] Statut robuste : confirmation pour revenir à une étape précédente (lot 4), envoi unique par run. Reste à tester : reprise réseau.
- [x] [FRONT] **Statuts automatiques (lot 4)** : après « En Route », « Artiste OK » quand le runner est passé à moins de 500 m du pick-up puis reparti (> 550 m), « Terminé » **jamais automatique** : à moins de 500 m de la destination (2 positions de suite, précision ≤ 150 m), l’appli propose un bandeau « marquer Terminé ? » et le runner valide à la main. Bouton « Annuler » (pour un « Artiste OK » automatique) sur le run, mention « 🤖 auto » au dispatch (écoute des seuls runs `statutAuto == true`). Suivi interrompu (> 2 min sans position, ou appli rouverte) : l’appli **propose** au lieu de changer seule. Pas d’automatisme si pick-up et destination sont à moins de 1,1 km. ⚠️ Un statut modifié ensuite par le dispatch (API → fiche) ne retire pas l’indicateur `statutAuto` : la mention « auto » peut rester.
- [x] [FRONT] **Mode conduite automatique (lot 4)** : appli ouverte, runner en service (hors pause), plus de 20 km/h pendant 8 s. Une ouverture par trajet ; quitté à la main, il ne se rouvre qu’après 1 min à l’arrêt. Le suivi GPS est désormais unique (`demarrerGps`) pour les statuts, la conduite et l’envoi de position.
- [ ] [FRONT] Mode réseau faible : l’état « ✓ / ⏳ Envoi / ⚠ Hors ligne » et la consultation sur cache existent ; manque une file d’attente des écritures avec réessai.
- [x] [BACK] Passage en `Artiste OK` : enregistrer l’événement + calculer ETA (Maps) + notification crew (« X arrive vers HH:MM, pax, loge, alerte régime »). **Abandonné (27/12/2026) : pas d'ETA Maps ; alerte d'arrivée à 1 km et estimation sans GPS faites au lot 5.**

## 3. Écran Dispatch (coordination)
- [x] [FRONT] Tableau Arrivées/Départs par artiste et par jour, filtres (jour, à attribuer, alertes, recherche artiste/runner) **(existe)**.
- [x] [FRONT] Attribution (menu runners avec dispos), panneau d’édition, détection de modification concurrente (`etag`) **(existe)**.
- [x] [FRONT] Création rapide « + Run » et « + » par colonne avec hôtel pré-rempli **(existe)**.
- [x] [FRONT] Présence des runners connectés **(existe)**.
- [x] [FRONT] « ✉️ runs » : texte des runs à envoyer à l’artiste (FR/EN) **(existe)**.
- [x] [FRONT] Lisibilité mobile : le tableau a 14 colonnes, prévoir une vue mobile compacte (ou réserver ce tableau au desktop, cf. §8). **Fait (lot 3) : vue compacte sous 1024 px.**
- [x] [FRONT] Colonne « Départ » : le jour affiché est toujours le lendemain du show (`jourSuivant(a.jourShow)`), règle signalée comme fausse par l’analyse ; afficher le jour réel des runs de départ. **Fait (lot 3) : vraie date de départ.**
- [x] [BACK] Alertes et suggestions de runners calculées côté serveur : existent dans `dispatch_web` (modèle fiches), à reporter sur `RUNS`. **Abandonné : remplacé par Firestore (§0 bis, 27/12/2026).**

- [x] [FRONT/BACK] **Horaires des runs en 24 h, sans AM/PM** (00:00 à 23:59) partout : création et modification d’un run, fiches artistes, feuilles de route. Aujourd’hui le champ `<input type="time">` (`dispatch.js`) affiche AM/PM selon la langue du téléphone ou du navigateur : le remplacer par une saisie `HH:mm` validée, ou un choix par pas de 5 min. Vérifier aussi que les colonnes d’horaires du classeur ne sont pas formatées en AM/PM. **Fait (lot 2) : champs `data-h24` et `hourCycle h23`. Reste à vérifier : colonnes d'horaires du classeur non formatées en AM/PM.**

## 4. Écran Loges / Cuisine / Contacts
- [x] [FRONT] Mouvements du jour (arrivées/départs au festival) avec libellés compréhensibles **(existe)**.
- [x] [FRONT] Fiche artiste par onglets : artiste, planning, catering, drinks, repas, matériel, loge, invités, hôtel ; contacts cliquables ; photo **(existe)**.
- [x] [FRONT] Riders : cases « préparé », ajout/modification/suppression de produits, barre de progression par artiste **(existe)**.
- [x] [FRONT] Cuisine : totaux du jour par produit + détail par artiste, régimes mis en avant **(existe)**.
- [x] [BACK] Champ dédié « allergies / régime » (structuré) : aujourd’hui le front détecte par mots-clés (`ALERTE_ALIMENTAIRE`) dans les commentaires libres, ce qui n’est pas fiable. **Abandonné (§0 bis) : les allergies restent dans les commentaires.**
- [x] [FRONT/BACK] Statut global « loge prête » horodaté (lot 4) : bouton dans l’onglet Loge de la fiche, champs `statutLoge` / `statutLogeLe` de `artistes` (règles Firestore existantes), visible dans la liste et la fiche.
- [x] [FRONT] **Cuisine (lot 4)** : tous les commentaires de l’artiste en entier (loges, autres infos, runs, commentaires du rider hors repas), sans filtre par mot-clé ; ouverture directe sur la cuisine pour un compte cuisine seul ; la case « préparé » est ouverte à la cuisine côté API (`cocher`).
- [x] [FRONT/BACK] **Écran media (lot 4)** : onglet « Arrivées » (rôles media, admin), action `arrivees` : arrivés, en route, attendus, « sans run » ; aucun contact ni téléphone. L’heure des arrivés est l’heure prévue du run.
- [x] [FRONT/BACK] **Timeline (lot 4)** : onglet « Timeline » pour tous, concerts par scène et par jour, « en ce moment », copie gardée hors ligne (action `timeline`).
- [x] [BACK] Corriger la génération des feuilles/documents (riders incluent MATÉRIEL, contacts propres, colonnes non décalées) — selon ce qui reste généré côté Sheets. **Fait (lot 3) : riders et FDR générés par le code (`Exports_Fdr.gs`), matériel inclus.**

## 5. Carte
- [x] [FRONT] Carte Leaflet/OSM : runners en service, lieux fixes, run en cours, liste ; message clair si la carte ne charge pas **(existe)**.
- [x] [BACK] Source des positions : partage GPS opt-in du runner pendant son service **(existe)**.
- [x] [FRONT] Éviter l’appel `carte` et la recréation du minuteur à chaque rafraîchissement des données quand l’onglet carte est ouvert. **Fait (27/12/2026) : `carte.js` ne relance plus d'appel ni de minuteur tant que la carte est affichée.**
- [x] [FRONT] Carte rapide et hors ligne (lot 4) : Leaflet 1.9.4 dans `vendor/leaflet/` (plus d’unpkg), liste des runners (avec WhatsApp) affichée avant la carte et depuis la dernière réponse gardée, fonds de carte vus gardés par le service worker (cache `ead-tuiles`, 600 tuiles max).

- [x] [BACK/DATA] **Gare de Nantes : adresse côté sud, pas côté nord.** Fait : « 🚄 Gare Nantes » pointe sur la Gare Sud (`47.2159774, -1.5420802`) dans `Dispatch_Config.gs` et `runs_2027/Runs_Config.gs`, et dans l’onglet `_Lieux`. Durées de `_Trajets` à relire lors des tests.

## 6. PWA, offline & notifications
- [x] [FRONT] Service worker : cache versionné, réseau d’abord, pas de cache des appels API, fallback offline du shell, rechargement auto sur nouvelle version, bouton « Recharger complètement » **(existe)**.
- [ ] [FRONT] Tester installation PWA (Android + iOS « sur l’écran d’accueil ») et comportement standalone.
- [x] [FRONT] Notifications push : activation, enregistrement du jeton, refus, test, alerte sonore appli ouverte **(existe)**.
- [x] [FRONT] Notifications : deep-link vers le run concerné au clic (aujourd’hui ouvre seulement l’appli) ; gérer la révocation. **Fait (27/12/2026) : le clic ouvre l'onglet concerné (`runs` ou `loges`, voir `sw.js`, `ouvrirOngletDemande` dans `app.js`, paramètre `onglet` de `apiEnvoyerPush_`) ; sans droit sur cet onglet, rien ne change. Pas de lien vers le run précis. À republier dans Apps Script et à tester sur téléphone.**
- [x] [FRONT] **Bug** : à la déconnexion, `ead_push` reste en mémoire ; sur un téléphone partagé, le compte suivant n’est pas réabonné et les notifications partent vers le compte précédent. Effacer `ead_push` à la déconnexion (et désabonner côté serveur). **Corrigé (lot 0 2027, à vérifier sur téléphone : §3 de `TESTS_MANUELS.md`).**
- [x] [BACK] Vérifier quels événements métier déclenchent un push (run assigné, artiste à bord, changement critique) ; l’envoi Firebase existe (`Api_Notifs.gs`). **Fait : règles décidées en §0 bis et codées au lot 5 (`dispNotifier_`).**
- [x] [FRONT] UX sans notification : tout reste consultable par poll/rafraîchissement **(existe)**.

## 7. Qualité, sécurité, dette
- [x] [FRONT] Encodage : aucun mojibake trouvé dans les fichiers (UTF-8) — garder la vigilance lors des éditions en masse.
- [x] [FRONT] **Bug** : `Dispatch` est déclaré en `const` (pas sur `window`), donc `window.Dispatch` est toujours faux dans `app.js` : le panneau d’édition / menu dispatch reste ouvert quand on change d’onglet ou qu’on se déconnecte.
- [x] [FRONT] **Bug** : les photos artistes (base64) (corrigé : photos gardées en mémoire pendant la session, plus dans `localStorage` ; à réévaluer si le réseau est trop lent pour les recharger, l’option Cache API reste possible) sont stockées dans `localStorage` et peuvent saturer le quota ; l’écriture de `ead_donnees` (cache hors ligne) échoue alors silencieusement. Déplacer les photos (Cache API / IndexedDB) ou limiter leur nombre.
- [x] [FRONT] « + Run » global présélectionne le premier artiste de la liste : forcer un choix explicite.
- [x] [FRONT] Éviter les doubles soumissions partout (déjà fait pour l’édition dispatch et loges ; fait pour statut runner et attribution ; reste les cases « préparé »). **Fait (27/12/2026) : cases « préparé » verrouillées pendant l'envoi.**
- [x] [FRONT] Corriger `VERSION` dans `app.js` (`2027.11.27-h`, daté dans le futur) : passée à `2026.12.21-a`.
- [x] [FRONT] Petits tests manuels de non-régression documentés (checklist de smoke test) faute de tests auto : `TESTS_MANUELS.md`.
- [ ] [BACK] Nettoyer `_Indispo_Runners` : lancer `reconstruireIndispoRunners` (dans `appscript/code_2026/SuggestionRunner.gs`, à lancer à la main après recopie) pour la réinscrire depuis les runs affectés. Ne jamais lancer `resetEtReinitialiserRuns` (remet tous les runners à TODO). Nettoyer aussi les incohérences de données héritées (runners orphelins/accents, valeurs 00:00 modèle, entrées `_Indispo_Runners` orphelines) — ou les rendre inoffensives côté import.
- [x] [BACK] Mots de passe : codes personnels hachés + salés, plus de mot de passe en clair dans la feuille des comptes (`Api_Comptes.gs`).
- [x] [BACK] Retirer l’ancien mot de passe en clair de l’onglet `Utilisateurs` (AppSheet, colonne I) s’il est toujours là.
- [x] [REPO] Ajouter un `README.md` minimal (but, lancement local, lien vers `AGENTS.md`/`TODO.md`, rappel que le backend est externe).
- [x] [REPO] Mettre à jour `AGENTS.md` : statuts réels (`A faire` / `En Route` / `Artiste OK` / `Terminé` / `Run annulé`).
- [x] [REPO] Scripts Apps Script versionnés dans `appscript/` (backend en service) et `appscript/runs_2027/` (prototype `RUNS`), après audit : pas de secret, runners anonymisés (« Runner 1…6 »), `.gitignore` pour aperçus/captures/exports.
- [x] [BACK] **Urgent — faille d’accès** : dans le vrai projet Apps Script, supprimer `doGet` et `Dispatch_Index.html` (l’ancienne page « dispatch web » donnait lecture/écriture sans code à quiconque ouvre l’URL publique), recopier les `.gs` de `appscript/` (fonctions API renommées avec `_`), puis publier une nouvelle version du déploiement. Vérifier ensuite en navigation privée que l’URL n’affiche plus de page.
- [x] [BACK] Webhook AppSheet `doPostAppSheet` (écriture sans clé) : supprimé dans `appscript/code_2026/Code.gs` et `appscript/Api_Serveur.gs` (AppSheet n’est plus utilisé). Appliqué dans le projet Apps Script en service.
- [x] [REPO] Code 2026 versionné dans `appscript/code_2026/` (recopié dans le projet Apps Script en service) (contact et IDs Drive de la feuille de route → Script Properties, couleurs des runners lues dans `_Runners`, liste des runners de `SuggestionRunner.gs` lue dans `_Runners` (type « Runner »), doublon `reconstruireDashboardRuns` levé) + `appsscript.json`. Reste à recopier dans le vrai projet Apps Script.
- [ ] [TEST] Après recopie dans le projet Apps Script (à faire plus tard) : (1) « Mettre à jour Global Runs » : couleurs OK (fait) ; (2) « Générer Dashboard Général des Runners » : lance bien le dashboard 2026 ; (3) choix d’un runner en colonne R d’une fiche artiste → une ligne dans `_Indispo_Runners` (nom, jour, début = PU − 30 min sauf festival, fin = DO + 30 min, ID `Run Artiste: <fiche>_L<ligne>`) ; (4) la liste déroulante d’une ligne qui chevauche ne propose plus ce runner, une ligne sans chevauchement le propose encore ; (5) changer de runner ne laisse qu’une ligne d’indispo ; (6) modifier une heure ou un lieu (K:O) remet R à TODO et supprime l’indispo (comportement voulu, à confirmer).
- [x] [REPO] `prototype_2027/app_github/` marqué comme obsolète (voir Lot 0).

## 8. Pages desktop / admin (préparation, usage ordi)
> Cible : bureau (écran large), pas le terrain. Peut partager la même PWA/API mais avec une navigation/ mise en page adaptée desktop. Le manifeste force aujourd’hui `orientation: portrait`.

- [x] [FRONT] Créer une navigation “Admin/Préparation” (accès réservé rôle admin/dispatch) distincte des onglets terrain. **Fait (lot 2) : onglets Accueil, Artistes, Inventaire, Todo, Comptes selon les rôles.**
- [x] [FRONT/BACK] **Onglet `creation-rider`** : créer un artiste et lancer ses riders plus simplement que dans l’onglet Riders (rôle dédié, voir §0 « Rôles et vues »). **Fait (lot 2) : pages Artistes et riders.**
- [x] [DECISION/BACK] **Inventaire** : ajouter du matériel ou d’autres objets dans l’inventaire, ou modifier l’inventaire existant ? À cadrer avant de concevoir l’onglet `creation-rider` (les riders y font référence). **Tranché (§0 bis) : inventaire = catalogue, sans suivi de stock ; page Inventaire faite au lot 2.**
- [x] [FRONT/BACK] **Fiche artiste en mode ordi** (rôle dispatch) : infos, horaires et **liste de ses runs modifiables** (même panneau d’édition que le dispatch, écriture dans `RUNS` par `ID Run`), bouton « + Run » pré-rempli avec l’artiste, ajout d’un artiste au groupe (run partagé). C’est, avec le dashboard dispatch, l’un des deux seuls endroits où l’on modifie les runs. **Fait (lot 3) : runs modifiables depuis la fiche ; écriture dans Firestore (pas `RUNS`).**
- [x] [FRONT/BACK] **Artistes — créer/éditer une fiche** : nom, contact, téléphone, horaires (show/soundcheck/get-in), jour, scène/loge, statut, notes. **Fait (lot 2) : `artisteEnregistrer`.**
- [x] [FRONT/BACK] **Riders — saisie desktop** par artiste ; la saisie mobile existe déjà dans l’onglet Loges (réutiliser `enregistrerProduit`). **Fait (lot 2) : page rider.**
- [x] [FRONT/BACK] **Repas — listing imprimable** par artiste et par jour : un export Google Doc/PDF existe déjà (« 🍽️ Repas par jour », `exportRepas`). Décider si on garde cet export ou si on fait une vue HTML `@media print` ; vérifier quantités apéro/plat/dessert, n° loge, heure de service, allergies. **Décision : on garde l'export « 🍽️ Repas par jour » (PDF / Google Doc), pas de vue HTML d'impression.**
- [x] [FRONT] **Runs — dashboard desktop** : vue complète du planning (tous les runs) avec filtres/tri et édition. **Fait (lot 3) : tableau complet du dispatch à partir de 1024 px, avec filtres et édition.**
- [x] [FRONT/BACK] **Feuilles de route** : générer/ouvrir les feuilles de route (artiste/runner) depuis l’admin ; vérifier données (contacts, colonnes, horaires). **Fait (lot 3) : FDR bilingue générée depuis le dispatch et la page Exports.**
- [x] [FRONT/BACK] **Plaques d’immatriculation — listing imprimable** : export Google Doc/PDF « 🚗 Immatriculations » **(existe)** ; à vérifier sur données réelles.
- [ ] [FRONT] Toutes les vues “listing” : mise en page imprimable propre (A4, en-têtes, saut de page par jour/artiste, pas d’éléments UI).

## 9. Cuisine — tickets / envois (optionnel, à valider)
> Idée “type resto” : une tablette en cuisine affiche ce qu’il faut envoyer. À ne faire que si le besoin et le matériel (tablette) sont confirmés.

- [ ] [DECISION] Confirmer le flux : qui déclenche un ticket (loges/dispatch/auto selon horaire), qui le marque “en préparation / envoyé / livré”, et le contenu exact.
- [ ] [FRONT] Écran tablette cuisine (grand format, temps réel/poll) : file de tickets par heure/loge/artiste, statut, notes/allergies très visibles.
- [ ] [BACK] Modèle de données “ticket” (lié artiste/jour/service/loge) + actions API (créer, changer statut) + horodatage.
- [ ] [FRONT] Alerte sonore ou visuelle sur nouveau ticket (le bip + vibration existent déjà pour les notifications appli ouverte).
- [ ] [FRONT] Fallback sans tablette : la vue cuisine de l’onglet Loges et l’export « Repas par jour » restent la référence.

## 10. Plus tard (post-MVP)
- [ ] [BACK/DECISION] Panneau latéral Google Sheets « ✏️ Modifier les runs de cet artiste » depuis une fiche artiste (formulaire qui écrit dans `RUNS` par `ID Run`, la fiche reste en lecture seule). Remplacerait le menu « ➕ Nouveau run pour l’artiste affiché » du prototype, qui ouvre `RUNS`.
- [ ] [BACK/DECISION] Feuille de route artiste (Google Doc généré depuis un modèle : planning show/soundcheck et runs, hôtel, repas, places, contacts du stage). Code dans `appscript/code_2026/GenerateurFDR.gs` + `Runs_FDR.gs`. Le modèle Google Doc n’est plus disponible : à retrouver ou refaire avant toute réutilisation, et décider si la fonctionnalité sert encore en 2027.
- [ ] [BACK] Formulaire de demandes (Google Form) managers → alimentation du classeur (riders/vols-trains/invités).
- [ ] [BACK] Vrai stock (entrées/sorties, consommable vs réutilisable, scan code-barres).
- [ ] [BACK] Bilan fin d’édition (runs par runner, coûts, consommé vs commandé).
- [ ] [FRONT] Mode “préparation des loges” dédié (progression par loge/artiste) — la barre de progression par artiste existe déjà.
- [ ] [FRONT] Améliorations accessibilité (contrastes, tailles cibles, libellés boutons).

- [x] [LOT5] Notifications : alerte d'arrivée unique à 1 km (loges, cuisine, media, dispatch-run, admin), secours sans GPS (bouton « J'arrive » + alerte « arrivée estimée vers HH:MM » via piRappels), rappel runner 17 à 12 min avant, annulation vers runner + admin, plus aucune notification de statut pour le dispatch, début réglable par l'admin (défaut vendredi 23/07/2027 12 h, écran Moi), bouton admin « Partager dans le groupe » (wa.me prérempli). À republier : nouvelle version du déploiement Apps Script.

## FDR artiste en ligne (30/12/2026, code fait, à publier et tester)
- [x] Page `fdr.html` (FR/EN) : lien personnel + code, 10 sections, repas par quantités, documents joints, PDF à remplir, Word.
- [x] Temps de soundcheck demandé à l'artiste seulement si la fiche n'a pas d'horaire.
- [x] Suivi équipe : bloc « FDR en ligne » de la fiche artiste et résumé sur l'accueil (président, creation-rider, admin).
- [x] Décision : la FDR reste séparée (aucun report dans riders, runs ou fiches) ; conservation avec effacement à la demande.
- [ ] Publier sur Apps Script et GitHub Pages, classer les produits REPAS, passer `TESTS_MANUELS.md` (FDR en ligne).
- [ ] La date limite par défaut est le 01/07/2027 (`FDR_CFG.LIMITE_DEFAUT`), réglable par artiste.
