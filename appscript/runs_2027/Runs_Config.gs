/**
 * PROTOTYPE 2027 - TABLE RUNS MAÎTRE
 * Paramètres partagés par les fichiers Runs_*.gs.
 * Tout est préfixé RUNS_ / runs pour cohabiter avec le code 2026 sans collision de noms.
 */

const RUNS_CFG = {
  SHEET: "RUNS",
  SHEET_RUNNERS: "_Runners",
  SHEET_LIEUX: "_Lieux",
  SHEET_TRAJETS: "_Trajets",
  SHEET_INDISPOS: "_Indispos",
  SHEET_PLANNING: "_Planning Runners",
  SHEET_LISTE_ARTISTES: "_Liste_Artistes",

  LIEU_FESTIVAL: "🎪 EAD",
  TRAJET_DEFAUT_MIN: 30,
  MARGE_MIN: 10,
  RUNNER_A_ATTRIBUER: "TODO",
  STATUTS: ["A faire", "En Route", "Artiste OK", "Terminé", "Run annulé"],
  STATUT_ANNULE: "Run annulé",
  SENS: ["Arrivée", "Départ", "Inter-site"],

  // Dates réelles de l'édition. Seule chose à changer d'une année sur l'autre.
  JOURS_FESTIVAL: {
    jeudi: "2026-07-23",
    vendredi: "2026-07-24",
    samedi: "2026-07-25",
    dimanche: "2026-07-26",
    lundi: "2026-07-27"
  },

  // Une "journée festival" va de 06:00 à 06:00 le lendemain (les runs de nuit restent sur la soirée).
  HEURE_DEBUT_JOURNEE: 6,

  FICHE_PREMIERE_LIGNE: 17,
  FICHE_DERNIERE_LIGNE: 67,
  FICHE_PREMIERE_COLONNE: 11, // K
  FICHE_NB_COLONNES: 10,      // K:T
  ONGLETS_EXCLUS: ["GLOBAL ARTISTES", "AppsScript", "RUNS"]
};

const RUNS_COL = {
  ID: 1, ARTISTE: 2, SENS: 3, DATE: 4, PU: 5, LIEU_PU: 6, DO: 7, LIEU_DO: 8,
  PAX: 9, RUNNER: 10, STATUT: 11, TRANSPORT: 12, COMMENTAIRE: 13,
  ID_ARTISTE: 14, DEBUT: 15, FIN: 16, ALERTE: 17, SUGGESTION: 18, MODIF: 19
};
const RUNS_NB_COLS = 19;
const RUNS_NB_COLS_SAISIE = 13;     // A:M saisies par l'humain ou l'app
const RUNS_NB_COLS_CALCULEES = 5;   // N:R écrites par le script

const RUNS_ENTETES = [
  "ID Run", "Artiste", "Sens", "Date pick-up", "Heure pick-up", "Lieu pick-up",
  "Heure drop-off", "Lieu drop-off", "Pax", "Runner", "Statut", "Vol / Train", "Commentaire",
  "ID Artiste", "Début", "Fin", "⚠️ Alertes", "💡 Runners dispo", "Modifié le"
];

// Nom | Type (Runner / Externe / A attribuer) | Places véhicule | Couleur | Téléphone
// Valeurs d'installation seulement : les vrais prénoms se saisissent dans l'onglet _Runners (dépôt public).
const RUNS_RUNNERS_DEFAUT = [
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

const RUNS_LIEUX_DEFAUT = [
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

const RUNS_JOURS_COURTS = ["dim", "lun", "mar", "mer", "jeu", "ven", "sam"];
