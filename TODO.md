# TODO — EAD Backstage

Backlog pour implémenter l’app du festival. Basé sur `agent_chats/analyse_app2026.md` et l’état actuel du repo.

Légende : `[FRONT]` = ce repo (PWA) · `[BACK]` = hors repo (Google Sheets / Apps Script / Firebase) · `[DECISION]` = à trancher.

## 0. Décisions à trancher (avant de figer l’implémentation)
- [ ] [DECISION] **Source de vérité des runs** : confirmer le modèle cible « onglet `RUNS` maître (1 ligne = 1 run, `ID Run` stable) + fiches artistes en lecture seule ». C’est le prérequis qui simplifie tout le reste.
- [x] [DECISION] **Périmètre “hiver” vs “printemps”** : ordre validé (voir `AGENTS.md` § Ordre d’implémentation) : (1) fondation `RUNS` + app branchée dessus, (2) pages desktop/admin de préparation, (3) renforts PWA terrain (cache/offline, UX runner/loges, push, cuisine).
- [ ] [DECISION] **Authentification / rôles** : mot de passe = **nom de famille** de la personne (choix retenu, plus simple à gérer). Préciser la règle (casse/accents/espaces, homonymes) et conserver un jeton de session après connexion. Comptes nominatifs par personne/rôle (retrait simple). Prévoir un rôle/admin pour les pages desktop de préparation. Ne pas afficher les mots de passe en clair dans les feuilles/vues partagées.
- [ ] [DECISION] **Notifications** : canal retenu (push PWA/Firebase, notifications AppSheet, ou secours CallMeBot individuel). WhatsApp groupe auto = non retenu (payant/non fiable) sauf choix contraire.
- [ ] [DECISION] **Géolocalisation / “Artiste à bord”** : confirmer le comportement (bouton runner → calcul ETA Maps côté serveur → notification au crew). Définir qui reçoit quoi, et la gestion du consentement/partage de position.
- [ ] [DECISION] **Fiches artistes** : garder des fiches par onglet ou passer à une fiche unique avec menu déroulant (les deux compatibles avec la vue `RUNS`).
- [ ] [DECISION] **Cuisine “tickets” (type resto)** : valider le besoin réel (qui crée le ticket, qui le voit, quel contenu : artiste/loge/heure/plat/quantité/note). Confirmer le matériel (tablette en cuisine ? écran partagé ?) et le niveau de temps réel requis. À traiter comme module optionnel si matériel dispo.

## 1. Fondations données & API (bloquant)
- [ ] [BACK] Créer le modèle `RUNS` maître (ID stable `RUN-0001`, date/heure pick-up réelle, drop-off auto, lieux/artiste/runner/statut en listes déroulantes strictes, pax, véhicule, notes).
- [ ] [BACK] Ajouter les colonnes calculées utiles : « ⚠️ Alertes » (runner manquant, conflit + trajet à vide, indispo, dépassement places, champ manquant) et « 💡 Runners dispo ».
- [ ] [BACK] Règle métier : **changer une heure ne remet jamais le runner à vide** ; conflit = alerte, pas effacement.
- [ ] [BACK] Fiches artistes : bloc runs alimenté par formule depuis `RUNS` (lecture seule, plus de synchro fragile).
- [ ] [BACK] Importer/convertir les runs 2026 vers `RUNS` (dates réelles, revue manuelle des cas “après minuit”).
- [ ] [BACK] Matrice `_Trajets` (durées) + remplissage via Google Maps ; fuseau classeur/script = Europe/Paris.
- [ ] [BACK] Exposer une API Web App Apps Script stable pour le front (`donnees`, `poll` versionné, actions d’écriture). Documenter le contrat (forme de `donnees`, champs run, rôles, codes erreur).
- [ ] [BACK] Sécuriser `doPost`/l’API : exiger un secret/jeton serveur (pas d’URL ouverte en écriture), valider les entrées, contrôler les droits par rôle.
- [ ] [FRONT] Aligner le front sur le contrat API final (noms de champs, statuts, `version`, structure `runs`/`jours`/`artistes`/`runners`/`adresses`). Gérer proprement `auth:false` et les erreurs réseau.

## 2. Écran Runner (terrain, priorité haute)
- [ ] [FRONT] Vue « Mes runs » ultra lisible : prochains runs triés, heure, artiste, pax, lieu pick-up/drop-off, notes, statut actuel.
- [ ] [FRONT] Gros boutons d’action sans ambiguïté : **En route** / **Artiste à bord** / **Terminé** (et accès « Annuler » si autorisé) ; confirmation minimale, retour visuel immédiat.
- [ ] [FRONT] Afficher les infos de contact/action utiles (appel/WhatsApp, itinéraire) avec un tap.
- [ ] [FRONT] Gérer l’horodatage/statut de façon robuste (idempotent, pas de régression si double tap / reprise réseau).
- [ ] [FRONT] Mode réseau faible : indiquer l’état synchro (« envoyé / en attente / hors ligne »), réessayer les écritures, ne pas bloquer la consultation sur cache.
- [ ] [BACK] Action “Artiste à bord” : enregistrer l’événement + calculer ETA (Maps, temps de trajet) + déclencher la notification crew (« X arrive vers HH:MM, pax, loge, alerte régime »).

## 3. Écran Dispatch (coordination)
- [ ] [FRONT] Liste/colonnes Arrivées-Départs par jour, filtres (à attribuer, alertes, recherche artiste/runner) — conserver la lisibilité sur mobile.
- [ ] [FRONT] Attribution/édition d’un run : runner, heure, lieu, pax, véhicule, notes ; refléter les alertes serveur (conflit/indispo/trajet à vide).
- [ ] [FRONT] Création rapide d’un run (« + Run ») avec valeurs par défaut cohérentes.
- [ ] [FRONT] Afficher la présence/activité des runners et le dernier refresh (`version`/poll) de façon fiable.
- [ ] [BACK] Calcul serveur des alertes et des suggestions de runners (dispo, déjà sur place, moins chargé) — le front affiche, ne recalcule pas la vérité métier.

## 4. Écran Loges / Cuisine / Contacts
- [ ] [FRONT] Mouvements du jour (arrivées/départs) avec statut clair et libellés compréhensibles.
- [ ] [FRONT] Fiche artiste : planning, catering/drinks/repas/matériel/loge/hôtel/invitations, contacts cliquables ; mise en évidence des allergies/régimes.
- [ ] [FRONT] Cuisine : vue par jour/service avec quantités par catégorie (menu fixe) et repères loge/heure ; allergies en évidence.
- [ ] [BACK] Champ dédié « allergies / régime » (structuré) en plus des commentaires libres, pour pouvoir l’afficher/filtrer sûrement.
- [ ] [FRONT/BACK] Check-list de préparation par loge (statut « loge prête ») visible par l’équipe et horodatée.
- [ ] [BACK] Corriger la génération des feuilles/documents (riders incluent MATÉRIEL, contacts propres, colonnes non décalées) — selon ce qui reste généré côté Sheets.

## 5. Carte
- [ ] [FRONT] Carte des runners en service / lieux fixes / run en cours ; gérer l’absence de réseau (tuile/carte indisponible = message clair, pas de plantage).
- [ ] [BACK/DECISION] Définir la source de positions (partage GPS opt-in du runner ?) et la fréquence de mise à jour ; respecter la vie privée.

## 6. PWA, offline & notifications
- [ ] [FRONT] Vérifier le cache SW : versionnage, mise à jour propre (nouvelle version), pas de cache des appels API, fallback offline pour le shell.
- [ ] [FRONT] Tester installation PWA (Android + iOS « sur l’écran d’accueil ») et comportement standalone.
- [ ] [FRONT] Notifications push : parcours d’activation, enregistrement du token, gestion refus/révocation, deep-link vers l’onglet/run concerné.
- [ ] [BACK] Envoi des notifications (Firebase/FCM ou alternative retenue) déclenché sur événements métier (run assigné, artiste à bord, changement critique).
- [ ] [FRONT] Garantir une UX sans notification (tout reste consultable en poll/rafraîchissement).

## 7. Qualité, sécurité, dette
- [ ] [FRONT] Corriger l’encodage/mojibake des chaînes UI (accents/émojis) et figer les fichiers en UTF-8.
- [ ] [FRONT] Gérer les cas vides/erreurs (aucun run, run sans heure, champs manquants) sans affichage cassé.
- [ ] [FRONT] Éviter les doubles soumissions (boutons désactivés pendant l’envoi, garde `enCours`).
- [ ] [FRONT] Petits tests manuels de non-régression documentés (checklist de smoke test) faute de tests auto.
- [ ] [BACK] Nettoyer les incohérences de données héritées (runners orphelins/accents, valeurs 00:00 modèle, entrées `_Indispo_Runners` orphelines) — ou les rendre inoffensives côté import.
- [ ] [BACK/FRONT] **Gestion des mots de passe (nouvelle règle)** : le mot de passe est le **nom de famille** de la personne. Mettre à jour la vérification côté API/Apps Script (normalisation casse/accents/espaces, gestion des homonymes) et l’écran de connexion côté front (message clair, pas de mot de passe affiché). Ne stocker côté feuille que ce qui est nécessaire (idéalement hash/empreinte, pas le nom en clair comme “secret” lisible) ; retirer les mots de passe en clair des feuilles partagées.
- [ ] [REPO] Ajouter un `README.md` minimal (but, lancement local, lien vers `AGENTS.md`/`TODO.md`, rappel que le backend est externe).

## 8. Pages desktop / admin (préparation, usage ordi)
> Cible : bureau (écran large), pas le terrain. Peut partager la même PWA/API mais avec une navigation/ mise en page adaptée desktop.

- [ ] [FRONT] Créer une navigation “Admin/Préparation” (accès réservé rôle admin/dispatch) distincte des onglets terrain.
- [ ] [FRONT/BACK] **Artistes — créer/éditer une fiche** : nom, contact, téléphone, horaires (show/soundcheck/get-in), jour, scène/loge, statut, notes. (back : action API + écriture feuille/`RUNS` ref artiste)
- [ ] [FRONT/BACK] **Riders — saisir/éditer** par artiste : boissons, catering, repas, matériel, loge, etc. (catégories existantes) ; réutiliser le modèle rider/loges.
- [ ] [FRONT/BACK] **Repas — listing imprimable** par artiste et par jour : quantités apéro/plat 1/plat 2/dessert 1/dessert 2, n° loge, heure de service (déduite soundcheck/show), allergies/régimes en évidence. Vue HTML imprimable (`@media print`).
- [ ] [FRONT] **Runs — dashboard desktop** : vue complète du planning RUNS (tous les runs) avec filtres/tri et édition (complémentaire à la vue dispatch mobile).
- [ ] [FRONT/BACK] **Feuilles de route** : générer/ouvrir les feuilles de route (artiste/runner) depuis l’admin ; vérifier données (contacts, colonnes, horaires). (back : génération doc/PDF côté Apps Script)
- [ ] [FRONT/BACK] **Plaques d’immatriculation — listing imprimable** : liste des véhicules/plaques par artiste/jour/run (qui vient, quand, quel véhicule). Vue imprimable.
- [ ] [FRONT] Toutes les vues “listing” : mise en page imprimable propre (A4, en-têtes, saut de page par jour/artiste, pas d’éléments UI).

## 9. Cuisine — tickets / envois (optionnel, à valider)
> Idée “type resto” : une tablette en cuisine affiche ce qu’il faut envoyer. À ne faire que si le besoin et le matériel (tablette) sont confirmés.

- [ ] [DECISION] Confirmer le flux : qui déclenche un ticket (loges/dispatch/auto selon horaire), qui le marque “en préparation / envoyé / livré”, et le contenu exact.
- [ ] [FRONT] Écran tablette cuisine (grand format, temps réel/poll) : file de tickets par heure/loge/artiste, statut, notes/allergies très visibles.
- [ ] [BACK] Modèle de données “ticket” (lié artiste/jour/service/loge) + actions API (créer, changer statut) + horodatage.
- [ ] [FRONT] Notifications/alerte sonore ou visuelle optionnelle sur nouveau ticket (selon matériel/navigateur).
- [ ] [FRONT] Fallback sans tablette : la vue “Repas — listing imprimable” (section 8) reste la référence papier.

## 10. Plus tard (post-MVP)
- [ ] [BACK] Formulaire de demandes (Google Form) managers → alimentation du classeur (riders/vols-trains/invités).
- [ ] [BACK] Vrai stock (entrées/sorties, consommable vs réutilisable, scan code-barres).
- [ ] [BACK] Bilan fin d’édition (runs par runner, coûts, consommé vs commandé).
- [ ] [FRONT] Mode “préparation des loges” dédié (progression par loge/artiste).
- [ ] [FRONT] Améliorations accessibilité (contrastes, tailles cibles, libellés boutons).
