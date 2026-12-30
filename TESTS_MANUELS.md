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

- [x] « ▶️ Commencer mon service » : toast « Service commencé 🟢 » (et **pas** « Action inconnue : geoService »).
- [x] La barre de service passe à « 🟢 En service » et affiche « 📍 Position envoyée à HH:MM » dans les minutes qui suivent.
- [x] « ☕ Pause » : toast « En pause ☕ ». « ▶️ Reprendre » : toast « De retour 🟢 ».
- [x] « 🚗 Conduite » ouvre le mode conduite ; « Quitter » le ferme.
- [x] « ⏹ Fin » demande confirmation, puis toast « Service terminé ». La position n'est plus affichée.
- [x] Sur un compte dispatch ou loges, l'onglet **Carte** montre le runner en service à la bonne position, et plus à sa position après « Fin ».
- [ ] Refus de la localisation : message « Localisation refusée… » dans la barre de service.

## 3. Notifications et déconnexion (corrigé en lot 0)

Téléphone installé sur l'écran d'accueil (obligatoire sur iPhone).

- [x] Compte A : « Activer » dans « Moi » → « Notifications activées 🔔 ». « Tester » : la notification arrive sur A.
- [ ] Compte A : « Se déconnecter ». Dans « Moi » (après reconnexion avec B), l'état ne doit **pas** dire « ✅ Notifications activées » tant que B n'a pas activé.
- [x] Compte B, même téléphone : au démarrage, l'appareil s'abonne tout seul (ou « Activer » une fois). « Tester » : la notification arrive sur B.
- [ ] Après la déconnexion de A et la connexion de B, une notification envoyée à A **n'arrive plus** sur ce téléphone.
- [ ] Déconnexion **hors réseau** (mode avion) puis reconnexion de B en ligne : A ne reçoit plus rien sur ce téléphone (le jeton a été retiré de A à l'abonnement de B).
- [ ] Notifications refusées dans les réglages du téléphone : l'état affiche « ❌ Notifications bloquées… ».

## 4. Recap hôtel (corrigé en lot 0)

Ordinateur, classeur 2026 (copie de test).

- [x] Ajouter ou modifier une ligne « HOTEL » dans l'onglet `_Recap Produits` (ou lancer « 🔄 Reconstruction Totale Recaps » dans le menu).
- [x] L'onglet `_Recap Hotel` se remplit (colonnes à jour, pas vide).
- [x] Journal des exécutions Apps Script : aucune erreur `syncRecapHotel` ni `TypeError`.
- [x] Une cellule de date ou vide dans la colonne « jour » ne bloque pas la synchro (`syncAllToRecaps` va au bout).

## 5. Non-régression des vues

- [x] **Runner** : « Mes runs » affiche le prochain run et les étapes ; « En Route », « Artiste OK », « Terminé » changent le statut (et le statut revient si l'envoi échoue).
- [x] **Dispatch** : tableau arrivées/départs, filtres, attribution d'un runner, création d'un run, édition d'un run, « ✉️ runs » (FR et EN).
- [x] **Loges** : mouvements du jour, fiche artiste (onglets), cases « préparé » du rider, ajout et suppression de produit, photo.
- [x] **Carte** : runners, lieux, liste ; message clair si la carte ne charge pas.
- [ ] **Moi** : « Tester » les notifications.
- [x] **Moi** : export « 🍽️ Repas par jour » crée un PDF et un Google Doc.
- [ ] **Moi** : export « 🚗 Immatriculations » **reporté** : il faut d'abord une case dédiée aux plaques dans les fiches artiste (voir `TODO.md`, lot 3).
- [x] Recharge « ⟳ » de l'entête et « Recharger complètement » : l'appli revient, la connexion est conservée.

## 6. Réseau faible et hors ligne

- [x] Couper le réseau : l'appli s'ouvre et affiche les dernières données (« ⚠ Hors ligne » dans l'entête).
- [x] Une action faite hors ligne affiche « Pas envoyé : … » (rien n'est écrit en silence).
- [x] Retour du réseau : la vue se remet à jour au prochain passage du poll (quelques secondes).

## 7. Après les tests

- [ ] Noter les anomalies dans `TODO.md` (section concernée) avec la date et l'appareil.
- [ ] Les points qui échouent bloquent le gel du 9 juillet 2027 jusqu'à correction.

## Lot 4 : terrain (à faire sur téléphones réels, en juillet)
- [ ] Mes runs : photo et nom de l'artiste ; drapeau seulement pour un artiste non français (pays renseigné dans sa fiche) ; photo toujours là après passage en mode avion.
- [ ] Appuyer sur une étape déjà faite : confirmation « Revenir à … ? ».
- [ ] Statuts automatiques (Android et iPhone, appli ouverte) : « En Route », rester près du pick-up, repartir → « Artiste OK » tout seul, mention « 🤖 Statut passé automatiquement » ; arriver à moins de 500 m de la destination → bandeau « marquer Terminé ? » (jamais automatique : validation à la main).
- [ ] Bouton « Annuler » : retour au statut d'avant, et la transition ne se refait pas seule.
- [ ] Dispatch : mention « 🤖 auto » sur le run.
- [ ] Suivi interrompu (appli fermée puis rouverte après être reparti) : bandeau « passer à … ? », Oui / Non, aucun changement seul.
- [ ] Mode conduite : s'ouvre seul après quelques secondes à plus de 20 km/h, une seule fois ; « Quitter » le ferme et il ne se rouvre pas pendant le trajet.
- [ ] Carte : la liste des runners s'affiche tout de suite ; carte et fonds déjà vus visibles en mode avion ; bouton WhatsApp par runner.
- [ ] Timeline : concerts par scène, « en ce moment » juste, visible en mode avion après une première ouverture.
- [ ] Cuisine : tous les commentaires de l'artiste en entier (y compris sans mot-clé), case « préparé » cochable par un compte cuisine.
- [ ] Loges : « Loge prête » horodaté, visible par un autre compte.
- [ ] Media (compte sans autre rôle) : artistes arrivés / en route / sans run, aucun téléphone ni contact nulle part.
- [ ] Règles Firestore : `npm test` (runner : statutAuto / statutAvant autorisés, autre champ refusé) et `npm run test:terrain`.

## Lot 5 : notifications (à faire sur téléphones réels, Android et iPhone)
- [ ] Boutons du run : seulement « 🚗 Départ » et « ✅ Terminé » ; le statut courant est écrit ; lien discret « Artiste OK » à la main visible seulement en « En Route ».
- [ ] « Départ » : sort le runner de la pause, démarre son service s'il était hors service, passe le run « En Route » et ouvre le mode conduite (même après un « Quitter » précédent).
- [ ] « Artiste OK » passe seul en quittant le pick-up (appli ouverte) ; aucune notification n'est envoyée pour « En Route » ni « Artiste OK ».
- [ ] Notifications avant l'heure de début (réglage admin, écran Moi) : aucune notification automatique ne part, seul « Tester » fonctionne. Après l'heure : elles partent.
- [ ] Admin : changer l'heure de début des notifications dans l'écran Moi ; le message affiche la nouvelle heure.
- [ ] « J'arrive » : absent à plus de 3 km du festival ; apparaît à moins de 3 km pour un run « Artiste OK » vers le festival.
- [ ] Alerte à 1 km : part toute seule, une seule fois par run, vers loges, cuisine, media, dispatch-run et admin (pas au conducteur) ; le bouton se grise avec « Notification d'arrivée envoyée ».
- [ ] Bouton « J'arrive » (GPS coupé) : une alerte part ; un second appui, ou un autre téléphone, ne renvoie rien et le bouton est grisé.
- [ ] Secours sans GPS, appli fermée : « arrivée estimée vers HH:MM » part environ 10 min avant l'heure estimée si rien n'a alerté.
- [ ] « Terminé » vers le festival sans alerte préalable : une seule notification « est arrivé ». « Terminé » ailleurs : aucune notification.
- [ ] Runner : notification à l'attribution, à la modification et à l'annulation d'un run ; rappel entre 17 et 12 min avant le pick-up.
- [ ] Run annulé : le runner concerné et l'admin sont prévenus.
- [ ] Dispatch : plus aucune notification de changement de statut.
- [ ] Rôles cuisine et media : notifications activées sur leur téléphone, ils reçoivent l'alerte d'arrivée.
- [ ] iPhone : notifications seulement si l'appli est installée sur l'écran d'accueil (iOS 16.4 ou plus).
- [ ] Admin : « Partager dans le groupe » ouvre WhatsApp avec le message prérempli (prochains runs et lien de l'appli).

## Guide de démarrage (guide.js, à faire sur iPhone Safari, iPhone Chrome, Android Chrome, Android Samsung Internet)
- [ ] Après la 1re connexion, le guide s'ouvre seul ; l'accueil indique l'appareil et le navigateur, et l'état de chaque étape (✅ / À faire / 🔒).
- [ ] « Tout est déjà fait » ferme le guide, qui ne se rouvre plus seul (même après reconnexion) ; il reste ouvrable depuis Moi → « Ouvrir le guide ».
- [ ] Appli déjà installée + notifications et position autorisées : le guide ne s'ouvre pas du tout.
- [ ] iPhone dans Safari : 4 sous-étapes illustrées (Partager, Sur l'écran d'accueil, Ajouter, ouvrir l'icône) ; notifications verrouillées (🔒) tant que l'appli n'est pas ouverte depuis l'icône.
- [ ] iPhone dans Chrome : encart « Tu n'es pas dans Safari » + bouton « Copier le lien ».
- [ ] Depuis l'icône iPhone (nouvelle session) : reconnexion, le guide revient, installation ✅, il reste notifications et position.
- [ ] Android Chrome : bouton « Installer maintenant » quand le navigateur le propose ; sinon les 4 sous-étapes (menu ⋮, Installer l'application, Installer, icône). Samsung Internet : menu ☰ → Ajouter la page à → Écran d'accueil → Ajouter.
- [ ] « Activer les notifications » / « Activer la localisation » déclenchent la fenêtre du téléphone ; l'étape passe à ✅ après Autoriser.
- [ ] Après un refus : message d'aide avec le chemin des réglages du téléphone ; au retour dans l'appli l'état se revérifie (ou bouton « revérifier »).
- [ ] Déconnexion pendant que le guide est ouvert : le guide se ferme.
- [ ] Ordinateur : pas d'ouverture automatique ; ouvrable depuis Moi.

## FDR en ligne (artiste fictif, sur une copie du classeur)
1. Inventaire : mettre 2 ou 3 produits REPAS sur Entrée / Plat / Dessert.
2. Fiche artiste sans soundcheck : « Créer l'accès », envoyer le lien et le code.
3. En navigation privée : ouvrir le lien, saisir un mauvais code puis le bon.
4. Vérifier que le champ « temps de soundcheck » est là, remplir des sections, recharger : les réponses restent.
5. Joindre un PDF et une photo, télécharger PDF et Word, basculer en anglais, valider.
6. Côté équipe : statut « Validée », nouveautés, soundcheck demandé, documents ; saisir un soundcheck dans la fiche, le champ disparaît côté artiste.
7. Date limite passée : lecture seule. « Révoquer » : l'ancien lien ne marche plus.
8. Compte loges ou cuisine : pas de bloc FDR.
