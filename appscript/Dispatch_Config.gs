/**
 * DISPATCH WEB - CONFIGURATION
 * Dispatch des runs : les fiches artistes restent la source,
 * l'API de l'appli lit/écrit directement dans leur bloc RUNS (K17:S67 + colonnes V:X ajoutées).
 * Tout est préfixé DISP_ / disp pour cohabiter avec le code 2026.
 */

const DISP_CFG = {
  // Bloc runs des fiches artistes (numéros de colonnes, 1 = A)
  FICHE: {
    PREMIERE_LIGNE: 17,
    DERNIERE_LIGNE: 67,
    SENS: 11,          // K
    PU: 12,            // L
    LIEU_PU: 13,       // M
    DO: 14,            // N
    LIEU_DO: 15,       // O
    PAX: 16,           // P
    STATUT: 17,        // Q
    RUNNER: 18,        // R
    COMMENTAIRE: 19,   // S
    ID: 22,            // V  identifiant stable du run (ne bouge pas si on trie)
    GROUPE: 23,        // W  même valeur dans plusieurs fiches = run partagé (même voiture)
    JOUR_FORCE: 24     // X  jour du pick-up quand la règle automatique ne convient pas
  },
  CELL_NOM: "B3",
  CELL_ID_ARTISTE: "B4",
  CELL_STAGE: "B6",
  CELL_JOUR_SHOW: "B9",
  CELL_HOTEL: "I4",
  CELL_SHOW: "E8",
  // Infos reprises dans le dashboard (mêmes cellules que reconstruireDashboardRuns 2026)
  CELL_TEL: "E4",
  CELL_CONTACT: "E5",
  CELL_SHOW_FIN: "F8",
  CELL_SOUND: "E9",
  CELL_SOUND_FIN: "F9",
  CELL_GET_IN: "I10",
  CELL_COM_LOGES: "L5",
  CELL_COM_RUNS: "L6",
  CELL_COM_AUTRES: "L7",
  CELL_LANGUE: "L9",
  // Infos loges
  CELL_LOGE: "B7",
  CELL_VEHICULE: "E11",
  // Immatriculations de l'artiste : « AA-123-BB (type ou commentaire); CC-456-DD (type) », séparées par des points-virgules.
  CELL_IMMAT: "L11",
  CELL_INSTALLATION: "I11",
  CELL_BACKSTAGE: "I12",

  // Blocs PRODUITS (A:D) et INVITATIONS (F:I) des fiches, sur les mêmes lignes que les runs.
  // E est vide dans les fiches 2026 : l'appli y met la case « préparé ».
  // REPAS_JOUR / REPAS_HEURE : colonnes jour et heure des lignes REPAS (0 = pas encore créées : jour du show).
  RIDER: { CAT: 1, PRODUIT: 2, QTE: 3, COM: 4, FAIT: 5, INV_TYPE: 6, INV_NOM: 7, INV_PRENOM: 8, INV_COM: 9, REPAS_JOUR: 0, REPAS_HEURE: 0 },
  // Véhicules des runners : colonnes de _Runners (6 = F)
  RUNNERS_COL_PLAQUE: 6,
  RUNNERS_COL_MODELE: 7,
  CATEGORIES_RIDER: ["CATERING", "DRINK", "REPAS", "MATÉRIEL", "FOURNITURE", "LOGE", "HOTEL"],
  SHEET_MENUS: "_Menu Déroulants",
  // Colonne de _Menu Déroulants qui liste les produits de chaque catégorie (mêmes numéros que updateDropdown 2026)
  MENUS_PAR_CATEGORIE: { HOTEL: 10, LOGE: 11, REPAS: 12, CATERING: 13, DRINK: 14, "MATÉRIEL": 15, FOURNITURE: 17 },
  SHEET_LISTE_ARTISTES: "_Liste_Artistes",
  PHOTOS_DOSSIER: "Liste_Artistes_Images",
  // Onglets du classeur BASE DE DONNÉES (relié par le menu, sinon cherchés dans ce classeur)
  SHEET_HOTELS: "Infos Hotels",
  SHEET_CREW: "Contacts_Crew",

  ONGLETS_EXCLUS: ["GLOBAL ARTISTES", "AppsScript"],

  SHEET_RUNNERS: "_Runners",
  SHEET_LIEUX: "_Lieux",
  SHEET_TRAJETS: "_Trajets",
  SHEET_INDISPOS: "_Indispos",
  SHEET_JOURNAL: "_Journal Dispatch",

  LIEU_FESTIVAL: "🎪 EAD",
  NOM_FESTIVAL: "Electr'au Dub",
  // Exports Google Doc + PDF : sous-dossier créé à côté du classeur
  EXPORTS_DOSSIER: "Exports",
  TRAJET_DEFAUT_MIN: 30,
  MARGE_MIN: 10,
  RUNNER_A_ATTRIBUER: "TODO",
  STATUTS: ["A faire", "En Route", "Artiste OK", "Terminé", "Run annulé"],
  STATUT_ANNULE: "Run annulé",
  SENS: ["Arrivée", "Départ"],

  // Seule chose à changer d'une édition à l'autre. 2027 : jeudi 22 (attribution des runs), festival vendredi 23 et samedi 24 juillet.
  JOURS_FESTIVAL: {
    jeudi: "2027-07-22",
    vendredi: "2027-07-23",
    samedi: "2027-07-24",
    dimanche: "2027-07-25",
    lundi: "2027-07-26"
  },
  // Une journée festival va de 06:00 à 06:00 : un pick-up à 02:00 est affiché avec la soirée de la veille.
  HEURE_DEBUT_JOURNEE: 6,

  POLL_SECONDES: 8,
  PRESENCE_SECONDES: 30,

  // Géolocalisation des runners (seulement « en service », appli ouverte)
  GEO_ENVOI_SECONDES: 120,
  GEO_CARTE_SECONDES: 30,
  GEO_POSITION_HEURES: 6,
  GEO_CONDUITE_SECONDES: 45,
  // Alerte « l'artiste arrive » : une seule par run, quand le runner est à moins de ARRIVEE_KM du festival.
  ARRIVEE_KM: 1,
  // Secours sans GPS : heure d'arrivée estimée = « Artiste OK » + temps de trajet.
  ARRIVEE_KMH: 50,
  ARRIVEE_DETOUR: 1.3,
  // Aucune notification avant ce moment (réglable par l'admin dans l'appli, onglet Moi).
  NOTIFS_DEBUT_DEFAUT: "2027-07-23T12:00:00+02:00",
  PAUSE_HORIZON_MIN: 90       // un runner en pause n'est pas proposé pour les runs qui commencent dans ce délai
};

// Nom | Type (Runner / Externe / A attribuer) | Places véhicule | Couleur | Téléphone
// Valeurs d'installation seulement : les vrais prénoms se saisissent dans l'onglet _Runners (dépôt public).
const DISP_RUNNERS_DEFAUT = [
  ["Runner 1", "Runner", "", "#f1c232", ""],
  ["Runner 2", "Runner", "", "#3c78d8", ""],
  ["Runner 3", "Runner", "", "#cc0000", ""],
  ["Runner 4", "Runner", "", "#38761d", ""],
  ["Runner 5", "Runner", "", "#674ea7", ""],
  ["Runner 6", "Runner", "", "#e69138", ""],
  ["UBER", "Externe", "", "#999999", ""],
  ["TAXI", "Externe", "", "#999999", ""],
  ["TODO", "A attribuer", "", "#ffffff", ""]
];

const DISP_LIEUX_DEFAUT = [
  ["🎪 EAD", "46.931372, -1.323698"],
  ["✈️ Aéroport Nantes", "Aéroport Nantes Atlantique, 44340 Bouguenais"],
  ["🚄 Gare Nantes", "47.2159774, -1.5420802"], // Gare Sud de Nantes (côté sud, pas la gare nord)
  ["🚄 Gare Montaigu", "Bd Alex Auvinet, 85600 Montaigu-Vendée"],
  ["🚄 Gare La Roche", "Pl. d'Estienne d'Orves, 85000 La Roche-sur-Yon"],
  ["🏨 St James Boufféré", "93 Rue du Fléchet, 85600 Montaigu-Vendée"],
  ["🏨 Océania Nantes", "1 Rue Pierre Latecoere, 44340 Bouguenais"],
  ["🏨 Bocage Chavagnes", "2-4 Rue de l'Espérance, 85250 Chavagnes-en-Paillers"],
  ["🏨 Mercure Nantes", "50/51 Quai de Malakoff, 44000 Nantes"],
  ["🏨 Les Voyageurs Montaigu", "9 Av. Villebois Mareuil, 85600 Montaigu"],
  ["🏨 Clos Métairie St Georges", "4 Imp. des Jonquilles, 85600 Montaigu-Vendée"],
  ["🏨 Kyriad Bouaye", "1 rue des Fretières, Les Champs d'Avaux, 44830 Bouaye"],
  ["Autre", ""]
];

const DISP_JOURS_COURTS = ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"];
