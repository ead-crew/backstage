# Checklist de tests manuels — EAD Backstage

Tests à faire à la main (pas de suite automatisée). À passer après chaque lot, et entièrement avant le gel du 9 juillet 2027.
Cocher `[x]` quand le point est vérifié. Noter la date, l'appareil (Android / iPhone / ordinateur) et le compte utilisé.

## 0. Avant de tester

- [x] Le projet Apps Script en service a été recopié depuis `appscript/` (et `code_2026/`) **et une nouvelle version du déploiement Web App a été publiée**. Sans nouvelle version, les corrections serveur ne sont pas actives.
- [x] `app.js` affiche la version `2026.12.22-a` dans l'écran « Moi » (bas de page). Sinon, faire « ⟳ Recharger complètement ».
- [x] Des comptes de test existent : un runner, un compte loges, un compte dispatch, et deux comptes runner (A et B) pour les tests de notifications.

## 1. Connexion et session

- [x] Connexion avec prénom et code personnel : l'onglet correspondant au rôle s'affiche.
- [x] Code faux : message « Nom ou code incorrect. », pas de connexion.
- [x] Déconnexion (« Se déconnecter » dans « Moi ») : retour à l'écran de connexion, le prénom reste prérempli.
- [x] Rechargement de la page après connexion : on reste connecté.

## 2. Position GPS du runner (corrigé en lot 0)

Compte runner, téléphone avec localisation autorisée.

- [ ] « ▶️ Commencer mon service » : toast « Service commencé 🟢 » (et **pas** « Action inconnue : geoService »).
- [ ] La barre de service passe à « 🟢 En service » et affiche « 📍 Position envoyée à HH:MM » dans les minutes qui suivent.
- [ ] « ☕ Pause » : toast « En pause ☕ ». « ▶️ Reprendre » : toast « De retour 🟢 ».
- [ ] « 🚗 Conduite » ouvre le mode conduite ; « Quitter » le ferme.
- [ ] « ⏹ Fin » demande confirmation, puis toast « Service terminé ». La position n'est plus affichée.
- [ ] Sur un compte dispatch ou loges, l'onglet **Carte** montre le runner en service à la bonne position, et plus à sa position après « Fin ».
- [ ] Refus de la localisation : message « Localisation refusée… » dans la barre de service.

## 3. Notifications et déconnexion (corrigé en lot 0)

Téléphone installé sur l'écran d'accueil (obligatoire sur iPhone).

- [ ] Compte A : « Activer » dans « Moi » → « Notifications activées 🔔 ». « Tester » : la notification arrive sur A.
- [ ] Compte A : « Se déconnecter ». Dans « Moi » (après reconnexion avec B), l'état ne doit **pas** dire « ✅ Notifications activées » tant que B n'a pas activé.
- [ ] Compte B, même téléphone : au démarrage, l'appareil s'abonne tout seul (ou « Activer » une fois). « Tester » : la notification arrive sur B.
- [ ] Après la déconnexion de A et la connexion de B, une notification envoyée à A **n'arrive plus** sur ce téléphone.
- [ ] Déconnexion **hors réseau** (mode avion) puis reconnexion de B en ligne : A ne reçoit plus rien sur ce téléphone (le jeton a été retiré de A à l'abonnement de B).
- [ ] Notifications refusées dans les réglages du téléphone : l'état affiche « ❌ Notifications bloquées… ».

## 4. Recap hôtel (corrigé en lot 0)

Ordinateur, classeur 2026 (copie de test).

- [ ] Ajouter ou modifier une ligne « HOTEL » dans l'onglet `_Recap Produits` (ou lancer « 🔄 Reconstruction Totale Recaps » dans le menu).
- [ ] L'onglet `_Recap Hotel` se remplit (colonnes à jour, pas vide).
- [ ] Journal des exécutions Apps Script : aucune erreur `syncRecapHotel` ni `TypeError`.
- [ ] Une cellule de date ou vide dans la colonne « jour » ne bloque pas la synchro (`syncAllToRecaps` va au bout).

## 5. Non-régression des vues

- [ ] **Runner** : « Mes runs » affiche le prochain run et les étapes ; « En Route », « Artiste OK », « Terminé » changent le statut (et le statut revient si l'envoi échoue).
- [ ] **Dispatch** : tableau arrivées/départs, filtres, attribution d'un runner, création d'un run, édition d'un run, « ✉️ runs » (FR et EN).
- [ ] **Loges** : mouvements du jour, fiche artiste (onglets), cases « préparé » du rider, ajout et suppression de produit, photo.
- [ ] **Carte** : runners, lieux, liste ; message clair si la carte ne charge pas.
- [ ] **Moi** : « Tester » les notifications.
- [x] **Moi** : export « 🍽️ Repas par jour » crée un PDF et un Google Doc (vérifié).
- [ ] **Moi** : export « 🚗 Immatriculations » **reporté** : il faut d'abord une case dédiée aux plaques dans les fiches artiste (voir `TODO.md`, lot 3).
- [ ] Recharge « ⟳ » de l'entête et « Recharger complètement » : l'appli revient, la connexion est conservée.

## 6. Réseau faible et hors ligne

- [ ] Couper le réseau : l'appli s'ouvre et affiche les dernières données (« ⚠ Hors ligne » dans l'entête).
- [ ] Une action faite hors ligne affiche « Pas envoyé : … » (rien n'est écrit en silence).
- [ ] Retour du réseau : la vue se remet à jour au prochain passage du poll (quelques secondes).

## 7. Après les tests

- [ ] Noter les anomalies dans `TODO.md` (section concernée) avec la date et l'appareil.
- [ ] Les points qui échouent bloquent le gel du 9 juillet 2027 jusqu'à correction.
