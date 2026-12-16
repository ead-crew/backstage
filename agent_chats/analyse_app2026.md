J'ai fini le prototype de la table `RUNS` maître, et l'analyse complète du projet est ci-dessous. Le moteur est testé hors Google (sous Node) sur des runs réels de 2026 et la syntaxe des fichiers est vérifiée. En revanche, rien n'a encore tourné dans ton Google Sheet : je n'y ai pas accès, la première exécution réelle sera la tienne, sur une copie.

## 1. Ce que fait le prototype (`prototype_2027/`)

Il répond à ta demande principale : un grand tableau, une ligne par run, rempli directement par la personne qui gère les runs. Les fiches artistes se mettent à jour toutes seules.

- **Onglet `RUNS`** : chaque run reçoit un identifiant stable (`RUN-0001`), qui ne dépend plus de la position de la ligne. On y saisit une vraie date de pick-up, avec calendrier au double-clic. Fini « jour du show + après minuit + [J-1] ».
- **Heure de drop-off auto** : si tu la laisses vide, elle est estimée à partir des temps de trajet.
- **Listes déroulantes strictes** pour l'artiste, le lieu, le runner et le statut : plus de « Ja » ou de « Jeremy » sans accent.
- **Colonne « ⚠️ Alertes »** : elle signale les runners à attribuer, les conflits (temps de trajet à vide compris), les indisponibilités, les dépassements de places et les champs manquants.
- **Colonne « 💡 Runners dispo »** : elle propose les 3 meilleurs runners libres, en privilégiant celui qui est déjà sur place et le moins chargé. Le test a bien proposé « Fabien (30 min à vide, 1 run) » quand Mathieu avait deux runs incompatibles.
- **Changer une heure ne vide plus le runner.** Une alerte rouge apparaît seulement s'il y a un vrai conflit.
- **Fiches artistes** : le bloc runs `K17:T67` devient une formule qui affiche les runs de l'artiste depuis `RUNS`. C'est de la lecture seule, toujours à jour, sans script de synchronisation.
- **Menu « ➕ Nouveau run pour l'artiste affiché »** : depuis une fiche, il ouvre `RUNS` avec l'artiste et la date déjà remplis.
- **Onglet `_Planning Runners`** : une ligne par runner, des cases de 15 min de 06:00 à 06:00, des couleurs par runner, le rouge pour les conflits. Le détail de chaque run s'affiche au survol.
- **Temps de trajet** : la matrice `_Trajets` peut être remplie automatiquement avec Google Maps, gratuit dans Apps Script.
- **Import des runs 2026** : il convertit l'ancienne logique en vraies dates. À relire en priorité : l'ancienne règle mettait tous les départs au lendemain du show.

AppSheet peut pointer directement sur `RUNS`, avec la colonne `ID Run` comme clé. Il n'y a plus besoin du webhook `doPost` ni de l'aller-retour entre `_Recap Runs` et les fiches.

**Pour l'essayer, sur une copie du classeur :**
1. Ouvre Extensions > Apps Script et ajoute les 5 fichiers `Runs_*.gs`. Ils ne touchent à aucune fonction existante.
2. Exécute `runsInstaller`, puis `runsInstallerDeclencheurs`.
3. Supprime l'ancien déclencheur `onChange` : sinon il réécrira les fiches par-dessus la nouvelle vue.
4. Dans le menu 🚐 RUNS 2027, lance « 📦 Importer », puis « 📋 Brancher les fiches », puis « 🧭 Trajets », puis « 🗓️ Planning ».
5. Mets le classeur et le script sur le fuseau Europe/Paris. L'installeur te prévient s'ils diffèrent.

## 2. Problèmes trouvés dans le code et les données actuels

**Critiques (risque de mauvaise info pendant le festival)**
- **Identifiants de run positionnels** (`QOM1_R3` correspond à la ligne 20). Si on insère, supprime ou trie une ligne dans une fiche, le statut envoyé par l'app s'écrit sur un autre run.
- **`batchWrite` vide puis réécrit tout l'onglet récap à chaque modification.** AppSheet peut lire une table à moitié vide. Les colonnes remplies par l'app (`Position_temp`, `ENVOI_REQUIS`) sont effacées pour l'artiste concerné. Un statut posé par un runner peut être écrasé si le webhook a échoué.
- **Trois règles différentes pour « après minuit »** : avant 5 h dans le récap et dans les feuilles de route runners, avant 6 h dans les indisponibilités, et « départ = lendemain » toujours. C'est ce qui obligeait à bricoler avec `[J-1]` et à saisir « Arrivée » pour des retours.
- **Modifier une heure de run remet le runner à « TODO ».**
- **Feuille de route artiste (`creerFeuilleDeRouteArtiste`)** :
  - Les colonnes sont décalées : le lieu est lu comme une heure, et la colonne runner apparaît comme heure de drop-off. Le tableau planning est donc faux et mal trié.
  - Le contact runner est codé en dur (Elie BABIN).
  - Les noms de repas attendus (« ASSORTIMENT APÉRO », « PLAT 1 »…) n'existent pas dans le menu : les quantités sortent toujours à 0.
- **Les numéros de `Contacts_Sound_Stage` s'affichent `#ERROR!`** : un « + » en tête est interprété comme une formule. Ce tableau est injecté dans les feuilles de route envoyées aux artistes.

**Importants**
- **`syncRecapHotel`** a une faute de frappe (`CONFIG.SHECA_PROD`) : la fonction ne s'exécute jamais. Et dans l'ancienne version, la colonne Stage recevait le nom de l'artiste.
- **Invitations** : leurs identifiants sont calculés après le filtrage des lignes vides. Une ligne vide dans la fiche suffit pour que la réécriture depuis le récap tombe sur la mauvaise ligne.
- **Liste des runners du script** : elle contient « Jeremy » alors que l'app utilise « Jérémy ». Un run attribué par le script n'apparaît pas dans son « Mes runs ».
- **Couverture partielle des runs** :
  - La logique runners s'arrête à la ligne 50 alors que le tableau va jusqu'à 67.
  - Un collage sur plusieurs lignes ne traite que la première.
- **`_Indispo_Runners`** contient des entrées orphelines (`QUEEN OMEGA_L29`, où il n'y a plus de run) et des noms libres (« Ja », « Paul », « Kevin »).
- **Valeurs 00:00 du modèle de fiche** : elles créent un faux « Get-in 00:00 samedi » pour chaque artiste, visible dans le récap et dans le dashboard.
- **Deux fonctions écrivent `_Dashboard Runs` avec des mises en page différentes.** Le menu « Mettre à jour Global Runs » le casse, et les couleurs des runners ne sont pas les mêmes d'un fichier à l'autre.
- **Les documents riders ignorent la catégorie MATÉRIEL** (fer à repasser, miroir, portant). C'est pourtant ce dont l'équipe loges a besoin.
- **Seul le premier hôtel est lu** (`I4`), alors que Queen Omega en avait deux.
- **Risque de dépassement de temps** : `onEdit` reconstruit tout le dashboard (environ 150 lectures de cellules) dans un déclencheur simple limité à 30 s. En plus, `onEdit` et `onChange` se déclenchent tous les deux sur une modification manuelle.

**Sécurité et données**
- **Le webhook `doPost` est ouvert sans clé secrète** : quiconque a l'URL peut écrire dans le fichier.
- **Un mot de passe est en clair dans `Utilisateurs`** (colonne I).
- **Stock** : les stocks initiaux sont à 1000 partout, donc le stock n'est pas vraiment suivi.
- **`_Bon de Commande`** : l'en-tête est décalé (les artistes sont en J, l'en-tête « Artistes impliqués » en K), et il contient les lignes LOGE.
- **Onglet orphelin** : `_Recap Artistes` n'est plus alimenté (il contient encore KSHMR et Le Klown).

## 3. Les outils existants

- **Payants** : Beatswitch, Lennd, Festival Pro, Master Tour et Daysheets couvrent les demandes artistes, l'hospitalité et le transport, mais sont chers.
- **Open source** :
  - Engelsystem : plannings de bénévoles.
  - pretix : billetterie.
  - Grist : tableur-base de données, un projet français.
  - Budibase, Appsmith et ToolJet : constructeurs d'applications sans code, qui savent lire Google Sheets.
  - Fleetbase : dispatch de chauffeurs.
  - Traccar et OwnTracks : géolocalisation.

Aucun outil gratuit ne couvre loges, runs et cuisine de bout en bout. Ton approche maison reste la bonne.

## 4. L'app : ce que je recommande avec tes réponses

**Point bloquant : AppSheet gratuit est limité à 10 utilisateurs de test.** Avec 10 à 25 personnes sur un compte Gmail, il faut soit payer, soit partager des comptes, comme tu le fais déjà avec le compte « Loges ».

Je propose donc deux étapes, Google Sheets restant la base dans les deux cas :
1. **Cet hiver :** le modèle `RUNS` ci-dessus, avec AppSheet branché directement dessus. Il fonctionne avec n'importe quelle app.
2. **Au printemps :** une app web installable sur l'écran d'accueil (PWA), hébergée gratuitement sur GitHub Pages, avec Apps Script comme API.
   - Elle n'a pas de limite d'utilisateurs, tu en maîtrises toute l'interface, et elle garde un cache hors-ligne (le réseau du site est mauvais).
   - Pour les runners : de gros boutons « Je pars », « Artiste à bord » et « Déposé ».
   - Pour l'équipe loges : un mode « préparation des loges ».

**Notifications (dans l'app ou sur WhatsApp) :**
- **Dans l'app** : la tâche « Send a notification » d'un bot AppSheet, à tester sur ton offre. Pour la future app web : notifications push via Firebase, gratuites. Sur iPhone, il faut iOS 16.4 ou plus et l'app ajoutée à l'écran d'accueil.
- **WhatsApp** : il n'existe pas de moyen gratuit et fiable de poster automatiquement dans un groupe.
  - L'API officielle de Meta est payante au message et ne gère pas simplement les groupes.
  - Les solutions non officielles, comme ton vieux PC, exposent le numéro à un bannissement.
  - En secours, CallMeBot (gratuit) peut envoyer un message individuel à chaque membre du crew, après une activation unique par personne.

L'idée « artiste à bord » : le runner appuie sur le bouton, Apps Script calcule l'heure d'arrivée avec Maps, et le crew reçoit « QUEEN OMEGA arrive vers 16:42, 7 personnes, loge 5, allergie fruits à coque ».

## 5. Autres idées de fonctionnalités

- **Feuille cuisine générée (menu fixe)** : par jour et par artiste, les quantités apéritif, plat 1 et 2, dessert 1 et 2, le numéro de loge, une heure de service déduite du soundcheck ou du show, et les allergies mises en évidence. Il faudrait un champ « allergies / régime » dédié, plutôt qu'un commentaire.
- **Formulaire de demandes (Google Form) envoyé aux managers** : riders, horaires de vol ou de train, invités. Les réponses arrivent directement dans le classeur.
- **Check-list de préparation par loge**, dont le statut « loge prête » prévient l'équipe.
- **Vrai stock** : entrées et sorties, distinction consommable / matériel réutilisable, scan des codes-barres déjà présents dans `_INVENTAIRE`.
- **Bilan automatique en fin d'édition** : runs par runner, coûts Uber, quantités consommées vs commandées, pour mieux commander l'année suivante.
- **Fiches artistes** : je peux te faire une maquette d'un onglet fiche unique avec menu déroulant. La formule `RUNS` fonctionne déjà pour les deux options.

Les scripts de lecture Excel et de test sont dans `.agent-scripts/`.