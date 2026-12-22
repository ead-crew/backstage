# TODO — EAD Backstage

Backlog pour implémenter l’app du festival. Basé sur `agent_chats/analyse_app2026.md` et l’état actuel du repo (bilan du 21/12/2026).

Légende : `[FRONT]` = ce repo (PWA) · `[BACK]` = hors repo (Google Sheets / Apps Script / Firebase) · `[DECISION]` = à trancher · `[REPO]` = organisation du dépôt.
`[x]` = fait · **(existe)** = déjà en place dans l’app actuelle (modèle « fiches artistes »), à rebrancher sur `RUNS` si ce modèle est retenu.

État actuel : la PWA est déjà fonctionnelle (runner, dispatch, loges, carte, « Moi », notifications Firebase, exports). Elle s’appuie sur le backend `prototype_2027/dispatch_web/` (fiches artistes + `key`/`etag`/`sheet`), pas encore sur `RUNS`.

## 0. Décisions
- [x] [DECISION] **Source de vérité des runs** : modèle « onglet `RUNS` maître (1 ligne = 1 run, `ID Run` stable) + fiches artistes en lecture seule ». Le prototype est dans `prototype_2027/archive_table_RUNS/` : renommer le dossier (ce n’est plus une archive).
- [x] [DECISION] **Où modifier les runs** : dans l’**application** uniquement — dashboard dispatch + fiche artiste en mode ordi (runs modifiables). Personne ne saisit à la main dans l’onglet `RUNS` (consultation/dépannage seulement). Les fiches artistes du Google Sheet affichent les runs en lecture seule ; pas de modification directe des cellules (synchro dans les deux sens = fragile). Panneau latéral Google Sheets : à revoir plus tard (§10).
- [x] [DECISION] **Périmètre “hiver” vs “printemps”** : ordre validé (voir `AGENTS.md` § Ordre d’implémentation) : (1) fondation `RUNS` + app branchée dessus, (2) pages desktop/admin de préparation, (3) renforts PWA terrain (cache/offline, UX runner/loges, push, cuisine).
- [x] [DECISION] **Authentification** : on garde le système actuel (code personnel aléatoire à 6 chiffres, stocké haché + salé, limite d’essais, jeton de session). La règle « mot de passe = nom de famille » est abandonnée (devinable, expose les données personnelles).
- [x] [DECISION] **Noms des statuts** : ceux du code et du backend font foi : `A faire` / `En Route` / `Artiste OK` / `Terminé` / `Run annulé`.
- [x] [DECISION] **Runs partagés (même voiture, plusieurs artistes)** : dans `RUNS`, une ligne par artiste, reliées par un identifiant de groupe (remplace « 🔗 Lier » qui copie le run dans une autre fiche).
- [x] [DECISION] **Dépôt de référence** : `backstage/` est le dépôt déployé ; `prototype_2027/app_github/` est une ancienne copie.
- [ ] [DECISION] **Notifications** : de fait, Firebase/FCM est déjà implémenté (activation, test, abonnement). À confirmer comme canal retenu ; CallMeBot individuel en secours éventuel. WhatsApp groupe auto = non retenu.
- [ ] [DECISION] **Géolocalisation / “Artiste à bord”** : le partage de position existe déjà (opt-in via « Commencer mon service », envoi toutes les 2 min, mode conduite). Reste à décider : calcul ETA Maps + notification crew au passage en `Artiste OK`, qui reçoit quoi. Aujourd’hui la carte est visible par tous les rôles connectés : à confirmer.
- [ ] [DECISION] **Fiches artistes** : garder des fiches par onglet ou passer à une fiche unique avec menu déroulant (les deux compatibles avec la vue `RUNS`).
- [ ] [DECISION] **Rôles et vues** (à implémenter, voir §1 et §8). Vue par rôle :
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

## 1. Fondations données & API (bloquant)
- [ ] [BACK] Créer le modèle `RUNS` maître (ID stable `RUN-0001`, date/heure pick-up réelle, drop-off auto, lieux/artiste/runner/statut en listes déroulantes strictes, pax, véhicule, notes, **ID de groupe** pour les runs partagés). Prototype : `prototype_2027/archive_table_RUNS/`.
- [ ] [BACK] Ajouter les colonnes calculées utiles : « ⚠️ Alertes » (runner manquant, conflit + trajet à vide, indispo, dépassement places, champ manquant) et « 💡 Runners dispo ».
- [ ] [BACK] Règle métier : **changer une heure ne remet jamais le runner à vide** ; conflit = alerte, pas effacement.
- [ ] [BACK] Fiches artistes : bloc runs alimenté par formule depuis `RUNS` (lecture seule, plus de synchro fragile).
- [ ] [BACK] Importer/convertir les runs 2026 vers `RUNS` (dates réelles, revue manuelle des cas “après minuit”).
- [ ] [BACK] Matrice `_Trajets` (durées) + remplissage via Google Maps ; fuseau classeur/script = Europe/Paris.
- [x] [BACK] API Web App Apps Script (`Api_Serveur.gs` : `doPost` avec marqueur `ead-runs`, jeton de session obligatoire hors `connexion`, droits contrôlés par rôle côté serveur).
- [ ] [FRONT/BACK] **Rôles multiples et vues par rôle** : aligner les rôles sur la matrice de §0 (`loges`, `runner`, `dispatch-run`, `creation-rider`, `admin`) ; le front calcule l’union des vues (`ONGLETS` dans `app.js` : aujourd’hui seulement `runner`, `dispatch`, `loges`, avec carte et moi pour tous) ; le serveur refuse les actions hors rôle (`Api_Comptes.gs`, `Api_Serveur.gs`). Mettre à jour la colonne Rôles de `_Comptes App` et l’affichage « Moi ».
- [ ] [BACK] Documenter le contrat API (forme de `donnees`, champs run, rôles, codes erreur) et le faire évoluer vers des écritures par `ID Run`.
- [ ] [FRONT] **Migration du front vers `RUNS`** (si retenu) — refonte, pas un simple alignement :
  - remplacer `key` / `etag` / `sheet` / `artistes[]` par `ID Run` (+ ID de groupe) dans `statut`, `enregistrerRun`, `ajouterRun` ;
  - supprimer la valeur spéciale `"TODO"` pour « runner à attribuer » (`dispatch.js`, `loges.js`) au profit d’un champ vide ;
  - remplacer « 🔗 Lier » (copie dans une autre fiche) par l’ajout d’un artiste au groupe ;
  - jour du run = date réelle de pick-up (plus de `jour` « auto », plus de `jourFestival` à 6 h côté front si le serveur fournit la date) ;
  - mettre à jour les libellés (« Enregistré dans la fiche », « Ce run n’existe plus dans la fiche »…).

## 2. Écran Runner (terrain, priorité haute)
- [x] [FRONT] Vue « Mes runs » : prochain run, « Ensuite », « Terminés et annulés », heure, artiste, pax, lieux, commentaire, statut **(existe)**.
- [x] [FRONT] Gros boutons d’étapes `En Route` / `Artiste OK` / `Terminé` **(existe)**.
- [x] [FRONT] Service / pause / fin de service, mode conduite (écran allumé, position continue) **(existe)**.
- [ ] [FRONT] Contact artiste/manager cliquable (WhatsApp) dans la carte runner (aujourd’hui : seulement « Itinéraire »).
- [ ] [FRONT] Statut robuste : empêcher le recul accidentel (les boutons des étapes déjà faites restent cliquables sans confirmation), désactiver pendant l’envoi, idempotent en cas de reprise réseau.
- [ ] [FRONT] Mode réseau faible : l’état « ✓ / ⏳ Envoi / ⚠ Hors ligne » et la consultation sur cache existent ; manque une file d’attente des écritures avec réessai.
- [ ] [BACK] Passage en `Artiste OK` : enregistrer l’événement + calculer ETA (Maps) + notification crew (« X arrive vers HH:MM, pax, loge, alerte régime »).

## 3. Écran Dispatch (coordination)
- [x] [FRONT] Tableau Arrivées/Départs par artiste et par jour, filtres (jour, à attribuer, alertes, recherche artiste/runner) **(existe)**.
- [x] [FRONT] Attribution (menu runners avec dispos), panneau d’édition, détection de modification concurrente (`etag`) **(existe)**.
- [x] [FRONT] Création rapide « + Run » et « + » par colonne avec hôtel pré-rempli **(existe)**.
- [x] [FRONT] Présence des runners connectés **(existe)**.
- [x] [FRONT] « ✉️ runs » : texte des runs à envoyer à l’artiste (FR/EN) **(existe)**.
- [ ] [FRONT] Lisibilité mobile : le tableau a 14 colonnes, prévoir une vue mobile compacte (ou réserver ce tableau au desktop, cf. §8).
- [ ] [FRONT] Colonne « Départ » : le jour affiché est toujours le lendemain du show (`jourSuivant(a.jourShow)`), règle signalée comme fausse par l’analyse ; afficher le jour réel des runs de départ.
- [ ] [BACK] Alertes et suggestions de runners calculées côté serveur : existent dans `dispatch_web` (modèle fiches), à reporter sur `RUNS`.

- [ ] [FRONT/BACK] **Horaires des runs en 24 h, sans AM/PM** (00:00 à 23:59) partout : création et modification d’un run, fiches artistes, feuilles de route. Aujourd’hui le champ `<input type="time">` (`dispatch.js`) affiche AM/PM selon la langue du téléphone ou du navigateur : le remplacer par une saisie `HH:mm` validée, ou un choix par pas de 5 min. Vérifier aussi que les colonnes d’horaires du classeur ne sont pas formatées en AM/PM.

## 4. Écran Loges / Cuisine / Contacts
- [x] [FRONT] Mouvements du jour (arrivées/départs au festival) avec libellés compréhensibles **(existe)**.
- [x] [FRONT] Fiche artiste par onglets : artiste, planning, catering, drinks, repas, matériel, loge, invités, hôtel ; contacts cliquables ; photo **(existe)**.
- [x] [FRONT] Riders : cases « préparé », ajout/modification/suppression de produits, barre de progression par artiste **(existe)**.
- [x] [FRONT] Cuisine : totaux du jour par produit + détail par artiste, régimes mis en avant **(existe)**.
- [ ] [BACK] Champ dédié « allergies / régime » (structuré) : aujourd’hui le front détecte par mots-clés (`ALERTE_ALIMENTAIRE`) dans les commentaires libres, ce qui n’est pas fiable.
- [ ] [FRONT/BACK] Statut global « loge prête » horodaté et visible par l’équipe (en plus des cases par produit).
- [ ] [BACK] Corriger la génération des feuilles/documents (riders incluent MATÉRIEL, contacts propres, colonnes non décalées) — selon ce qui reste généré côté Sheets.

## 5. Carte
- [x] [FRONT] Carte Leaflet/OSM : runners en service, lieux fixes, run en cours, liste ; message clair si la carte ne charge pas **(existe)**.
- [x] [BACK] Source des positions : partage GPS opt-in du runner pendant son service **(existe)**.
- [ ] [FRONT] Éviter l’appel `carte` et la recréation du minuteur à chaque rafraîchissement des données quand l’onglet carte est ouvert.
- [ ] [FRONT] Carte hors ligne : Leaflet (unpkg) et les tuiles ne sont pas mis en cache par le service worker.

- [ ] [BACK/DATA] **Gare de Nantes : adresse côté sud, pas côté nord.** Corriger le lieu « 🚄 Gare Nantes » (adresse actuelle : « Gare de Nantes, 27 Bd de Stalingrad, 44000 Nantes » dans `Dispatch_Config.gs` et `runs_2027/Runs_Config.gs`) et, si elles existent, les coordonnées de la fiche lieu (`_Lieux`), utilisées par la carte et les trajets. Vérifier aussi les durées de trajet liées à ce lieu (`_Trajets`).

## 6. PWA, offline & notifications
- [x] [FRONT] Service worker : cache versionné, réseau d’abord, pas de cache des appels API, fallback offline du shell, rechargement auto sur nouvelle version, bouton « Recharger complètement » **(existe)**.
- [ ] [FRONT] Tester installation PWA (Android + iOS « sur l’écran d’accueil ») et comportement standalone.
- [x] [FRONT] Notifications push : activation, enregistrement du jeton, refus, test, alerte sonore appli ouverte **(existe)**.
- [ ] [FRONT] Notifications : deep-link vers le run concerné au clic (aujourd’hui ouvre seulement l’appli) ; gérer la révocation.
- [ ] [FRONT] **Bug** : à la déconnexion, `ead_push` reste en mémoire ; sur un téléphone partagé, le compte suivant n’est pas réabonné et les notifications partent vers le compte précédent. Effacer `ead_push` à la déconnexion (et désabonner côté serveur).
- [ ] [BACK] Vérifier quels événements métier déclenchent un push (run assigné, artiste à bord, changement critique) ; l’envoi Firebase existe (`Api_Notifs.gs`).
- [x] [FRONT] UX sans notification : tout reste consultable par poll/rafraîchissement **(existe)**.

## 7. Qualité, sécurité, dette
- [x] [FRONT] Encodage : aucun mojibake trouvé dans les fichiers (UTF-8) — garder la vigilance lors des éditions en masse.
- [x] [FRONT] **Bug** : `Dispatch` est déclaré en `const` (pas sur `window`), donc `window.Dispatch` est toujours faux dans `app.js` : le panneau d’édition / menu dispatch reste ouvert quand on change d’onglet ou qu’on se déconnecte.
- [x] [FRONT] **Bug** : les photos artistes (base64) (corrigé : photos gardées en mémoire pendant la session, plus dans `localStorage` ; à réévaluer si le réseau est trop lent pour les recharger, l’option Cache API reste possible) sont stockées dans `localStorage` et peuvent saturer le quota ; l’écriture de `ead_donnees` (cache hors ligne) échoue alors silencieusement. Déplacer les photos (Cache API / IndexedDB) ou limiter leur nombre.
- [x] [FRONT] « + Run » global présélectionne le premier artiste de la liste : forcer un choix explicite.
- [ ] [FRONT] Éviter les doubles soumissions partout (déjà fait pour l’édition dispatch et loges ; fait pour statut runner et attribution ; reste les cases « préparé »).
- [x] [FRONT] Corriger `VERSION` dans `app.js` (`2027.11.27-h`, daté dans le futur) : passée à `2026.12.21-a`.
- [ ] [FRONT] Petits tests manuels de non-régression documentés (checklist de smoke test) faute de tests auto.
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
- [ ] [REPO] Supprimer ou marquer comme obsolète `prototype_2027/app_github/` (copie de `backstage/`).

## 8. Pages desktop / admin (préparation, usage ordi)
> Cible : bureau (écran large), pas le terrain. Peut partager la même PWA/API mais avec une navigation/ mise en page adaptée desktop. Le manifeste force aujourd’hui `orientation: portrait`.

- [ ] [FRONT] Créer une navigation “Admin/Préparation” (accès réservé rôle admin/dispatch) distincte des onglets terrain.
- [ ] [FRONT/BACK] **Onglet `creation-rider`** : créer un artiste et lancer ses riders plus simplement que dans l’onglet Riders (rôle dédié, voir §0 « Rôles et vues »).
- [ ] [DECISION/BACK] **Inventaire** : ajouter du matériel ou d’autres objets dans l’inventaire, ou modifier l’inventaire existant ? À cadrer avant de concevoir l’onglet `creation-rider` (les riders y font référence).
- [ ] [FRONT/BACK] **Fiche artiste en mode ordi** (rôle dispatch) : infos, horaires et **liste de ses runs modifiables** (même panneau d’édition que le dispatch, écriture dans `RUNS` par `ID Run`), bouton « + Run » pré-rempli avec l’artiste, ajout d’un artiste au groupe (run partagé). C’est, avec le dashboard dispatch, l’un des deux seuls endroits où l’on modifie les runs.
- [ ] [FRONT/BACK] **Artistes — créer/éditer une fiche** : nom, contact, téléphone, horaires (show/soundcheck/get-in), jour, scène/loge, statut, notes.
- [ ] [FRONT/BACK] **Riders — saisie desktop** par artiste ; la saisie mobile existe déjà dans l’onglet Loges (réutiliser `enregistrerProduit`).
- [ ] [FRONT/BACK] **Repas — listing imprimable** par artiste et par jour : un export Google Doc/PDF existe déjà (« 🍽️ Repas par jour », `exportRepas`). Décider si on garde cet export ou si on fait une vue HTML `@media print` ; vérifier quantités apéro/plat/dessert, n° loge, heure de service, allergies.
- [ ] [FRONT] **Runs — dashboard desktop** : vue complète du planning (tous les runs) avec filtres/tri et édition.
- [ ] [FRONT/BACK] **Feuilles de route** : générer/ouvrir les feuilles de route (artiste/runner) depuis l’admin ; vérifier données (contacts, colonnes, horaires).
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
