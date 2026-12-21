// ==========================================
// CONFIGURATION GLOBALE
// ==========================================
// Runners proposés = lignes de type « Runner » de l'onglet _Runners (aucun prénom dans le code : dépôt public).
let listeRunnersCache_ = null;
function listeRunners_() {
  if (listeRunnersCache_) return listeRunnersCache_;
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName("_Runners");
  listeRunnersCache_ = (!sheet || sheet.getLastRow() < 2) ? [] :
    sheet.getRange(2, 1, sheet.getLastRow() - 1, 2).getDisplayValues()
      .filter(r => String(r[0]).trim() && String(r[1]).trim() === "Runner")
      .map(r => String(r[0]).trim());
  return listeRunnersCache_;
}
const LIEU_FESTIVAL = "🎪 EAD";

// Colonnes du tableau RUNS (voir capture d'écran)
const COL_TYPE_RUN = 11;   // K - Arrivée/Départ
const COL_HORAIRE_PU = 12; // L - Horaire pick-up
const COL_LIEU_PU = 13;    // M - Lieu pick-up
const COL_HORAIRE_DO = 14; // N - Horaire drop-off
const COL_LIEU_DO = 15;    // O - Lieu drop-off
const COL_RUNNER = 18;     // R - Runner

const COLS_HORAIRE_LIEU = [COL_TYPE_RUN, COL_HORAIRE_PU, COL_LIEU_PU, COL_HORAIRE_DO, COL_LIEU_DO];

// ==========================================
// NB : le déclencheur onEdit() n'est PAS ici.
// Tu as déjà un onEdit() dans ton projet — colle l'extrait fourni
// dans la conversation à l'intérieur de sa section "POUR SUGGESTION RUNNERS".
// ==========================================

// ==========================================
// UTILITAIRE DE REMISE À ZÉRO (À LANCER UNE SEULE FOIS, MANUELLEMENT)
// Menu Apps Script > Sélectionner "resetEtReinitialiserRuns" > Exécuter
// ==========================================
const LIGNE_DEBUT_RUNS = 17;
const LIGNE_FIN_RUNS = 50; // ⚠️ aligne avec la vraie borne de ton tableau RUNS

function resetEtReinitialiserRuns() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheets = ss.getSheets();
  const nbRows = LIGNE_FIN_RUNS - LIGNE_DEBUT_RUNS + 1;
  const largeurHoraires = COL_HORAIRE_DO - COL_HORAIRE_PU + 1; // couvre L à N

  // 1. Vider _Indispo_Runners (on garde la ligne d'en-tête) — un seul appel
  const indispoSheet = ss.getSheetByName("_Indispo_Runners");
  if (indispoSheet) {
    const lastRow = indispoSheet.getLastRow();
    if (lastRow > 1) {
      indispoSheet.getRange(2, 1, lastRow - 1, 5).clearContent();
    }
  }

  // 2. Comme _Indispo_Runners est vide, TOUT LE MONDE est dispo partout :
  //    pas besoin de calculer runInfo/indispo ligne par ligne, on applique
  //    directement la liste complète à toute la colonne en une seule opération.
  const listeComplete = ["TODO", ...listeRunners_()];
  const rule = SpreadsheetApp.newDataValidation().requireValueInList(listeComplete, true).build();

  sheets.forEach(sheet => {
    const name = sheet.getName();
    if (name.startsWith("_") || name === "GLOBAL ARTISTES" || name === "AppsScript") return;

    // Une seule lecture groupée des horaires PU/DO pour tout le bloc
    const horaires = sheet.getRange(LIGNE_DEBUT_RUNS, COL_HORAIRE_PU, nbRows, largeurHoraires).getDisplayValues();

    const runnerRange = sheet.getRange(LIGNE_DEBUT_RUNS, COL_RUNNER, nbRows, 1);

    const nouvellesValeurs = horaires.map(ligne => {
      const heurePU = ligne[0];
      const heureDO = ligne[largeurHoraires - 1];
      return [(heurePU && heureDO) ? "TODO" : ""];
    });

    // Une seule écriture groupée des valeurs
    runnerRange.setValues(nouvellesValeurs);
    // Une seule règle de validation appliquée à toute la plage d'un coup
    runnerRange.setDataValidation(rule);
  });

  console.log("Réinitialisation terminée.");
}

// ==========================================
// UTILITAIRE DE RAFRAÎCHISSEMENT (À LANCER MANUELLEMENT après avoir
// ajouté/modifié une indispo à la main dans _Indispo_Runners)
// Menu Apps Script > Sélectionner "rafraichirTousLesMenusRunner" > Exécuter
// Ne touche PAS aux valeurs déjà saisies dans Runner, uniquement aux listes déroulantes.
// ==========================================
function rafraichirTousLesMenusRunner() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheets = ss.getSheets();
  const nbRows = LIGNE_FIN_RUNS - LIGNE_DEBUT_RUNS + 1;
  const largeurBloc = COL_LIEU_DO - COL_TYPE_RUN + 1; // couvre K à O

  // Lecture unique de _Indispo_Runners, partagée pour toutes les feuilles/lignes
  const indispoSheet = ss.getSheetByName("_Indispo_Runners");
  let indispoData = [];
  if (indispoSheet) {
    const lastRow = indispoSheet.getLastRow();
    if (lastRow >= 2) {
      indispoData = indispoSheet.getRange(2, 1, lastRow - 1, 5).getDisplayValues();
    }
  }

  sheets.forEach(sheet => {
    const name = sheet.getName();
    if (name.startsWith("_") || name === "GLOBAL ARTISTES" || name === "AppsScript") return;

    const jourFiche = String(sheet.getRange("B9").getValue()).trim();
    if (!jourFiche) return;

    // Une seule lecture groupée du bloc K:O pour toute la feuille
    const bloc = sheet.getRange(LIGNE_DEBUT_RUNS, COL_TYPE_RUN, nbRows, largeurBloc).getDisplayValues();

    for (let i = 0; i < nbRows; i++) {
      const row = LIGNE_DEBUT_RUNS + i;
      const typeRun = String(bloc[i][0]).trim();
      const heurePU = String(bloc[i][1]).trim();
      const lieuPU = String(bloc[i][2]).trim();
      const heureDO = String(bloc[i][3]).trim();
      const lieuDO = String(bloc[i][4]).trim();

      if (!heurePU || !heureDO) continue;

      const identifiantRun = `Run Artiste: ${name}_L${row}`;
      const runInfo = calculerPlageHoraireEtJour(jourFiche, heurePU, lieuPU, heureDO, lieuDO, typeRun);
      const runnersDispos = calculerRunnersDisponiblesDepuisCache(runInfo, identifiantRun, indispoData);

      const cellRunner = sheet.getRange(row, COL_RUNNER);
      cellRunner.setDataValidation(null);
      const rule = SpreadsheetApp.newDataValidation().requireValueInList(runnersDispos, true).build();
      cellRunner.setDataValidation(rule);
      // Note : on ne touche pas à la valeur de la cellule, seulement à sa liste déroulante.
      // Si un runner déjà assigné se retrouve en conflit avec la nouvelle indispo,
      // il reste affiché tel quel (pas de détection automatique de conflit rétroactif).
    }
  });

  console.log("Rafraîchissement des menus déroulants terminé.");
}

// ==========================================
// MOTEUR DES MENUS DÉROULANTS (LECTURE)
// ==========================================
function configurerMenuDeroulantArtiste(sheet, row) {
  const sheetName = sheet.getName();
  const jourFiche = String(sheet.getRange("B9").getValue()).trim();
  const typeRun = String(sheet.getRange(row, COL_TYPE_RUN).getValue()).trim();
  const heurePUText = sheet.getRange(row, COL_HORAIRE_PU).getDisplayValue();
  const lieuPU = String(sheet.getRange(row, COL_LIEU_PU).getValue()).trim();
  const heureDOText = sheet.getRange(row, COL_HORAIRE_DO).getDisplayValue();
  const lieuDO = String(sheet.getRange(row, COL_LIEU_DO).getValue()).trim();

  if (!heurePUText || !heureDOText || !jourFiche) return;

  const identifiantRun = `Run Artiste: ${sheetName}_L${row}`;

  const runInfo = calculerPlageHoraireEtJour(jourFiche, heurePUText, lieuPU, heureDOText, lieuDO, typeRun);
  const runnersDispos = obtenirRunnersDisponibles(runInfo, identifiantRun);

  const cellRunner = sheet.getRange(row, COL_RUNNER);

  cellRunner.setDataValidation(null);
  const rule = SpreadsheetApp.newDataValidation().requireValueInList(runnersDispos, true).build();
  cellRunner.setDataValidation(rule);

  if (cellRunner.getValue() === "") {
    cellRunner.setValue("TODO");
  }
}

// ==========================================
// MOTEUR D'INSCRIPTION DES INDISPO (ÉCRITURE)
// ==========================================
function mettreAJourIndisponibiliteRunner(sheet, row) {
  const sheetName = sheet.getName();
  const runner = String(sheet.getRange(row, COL_RUNNER).getValue()).trim();
  const identifiantRun = `Run Artiste: ${sheetName}_L${row}`;

  // RÈGLE : Quoi qu'il arrive, on nettoie d'abord l'ancienne indispo de cette ligne
  supprimerAncienneIndispo(identifiantRun);

  // Si c'est vide ou "TODO", on s'arrête là (l'ancienne indispo est déjà nettoyée)
  if (!runner || runner === "" || runner === "TODO") {
    return;
  }

  const jourFiche = String(sheet.getRange("B9").getValue()).trim();
  const typeRun = String(sheet.getRange(row, COL_TYPE_RUN).getValue()).trim();
  const heurePUText = sheet.getRange(row, COL_HORAIRE_PU).getDisplayValue();
  const lieuPU = String(sheet.getRange(row, COL_LIEU_PU).getValue()).trim();
  const heureDOText = sheet.getRange(row, COL_HORAIRE_DO).getDisplayValue();
  const lieuDO = String(sheet.getRange(row, COL_LIEU_DO).getValue()).trim();

  const runInfo = calculerPlageHoraireEtJour(jourFiche, heurePUText, lieuPU, heureDOText, lieuDO, typeRun);

  const heureDebStr = convertirMinutesEnHHMM(runInfo.debutAbsolu % 1440);
  const heureFinStr = convertirMinutesEnHHMM(runInfo.finAbsolu % 1440);

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const indispoSheet = ss.getSheetByName("_Indispo_Runners");
  if (indispoSheet) {
    indispoSheet.appendRow([runner, runInfo.jourCalcule, heureDebStr, heureFinStr, identifiantRun]);
  }
}

// ==========================================
// FONCTIONS INTERNES DE CALCULS
// ==========================================
function calculerPlageHoraireEtJour(jourBrut, heurePUStr, lieuPU, heureDOStr, lieuDO, typeRun) {
  const joursOrdre = ["vendredi", "samedi", "dimanche", "lundi"];
  let idxJour = joursOrdre.indexOf(jourBrut.toLowerCase());
  if (idxJour === -1) idxJour = 0;

  const convertirEnMinutes = (str) => {
    if (!str || !str.includes(":")) return 0;
    const p = str.split(":");
    return (parseInt(p[0], 10) * 60) + parseInt(p[1], 10);
  };

  let minPU = convertirEnMinutes(heurePUStr);
  let minDO = convertirEnMinutes(heureDOStr);

  // --- RÈGLE DES JOURS ---
  if (typeRun.toLowerCase() === "arrivée") {
    if (minPU < 360) {
      idxJour += 1; // Après minuit -> Jour suivant
    }
  } else if (typeRun.toLowerCase() === "départ") {
    idxJour += 1; // Départ -> Jour suivant direct
  }

  // --- RÈGLE DES TRAJETS À VIDE (MARGES) ---
  const dureeRun = (minDO < minPU) ? (minDO + 1440) - minPU : minDO - minPU;
  let margeAvant = 30;
  let margeApres = 30;

  if (lieuPU === LIEU_FESTIVAL) {
    margeAvant = 0;
    margeApres = dureeRun;
  } else if (lieuDO === LIEU_FESTIVAL) {
    margeAvant = dureeRun;
    margeApres = 0;
  }

  if (minDO < minPU) {
    minDO += 1440;
  }

  return {
    jourCalcule: joursOrdre[idxJour] || jourBrut.toLowerCase(),
    joursOrdre: joursOrdre,
    idxJour: idxJour,
    debutAbsolu: (idxJour * 1440) + minPU - margeAvant,
    finAbsolu: (idxJour * 1440) + minDO + margeApres
  };
}

function obtenirRunnersDisponibles(runInfo, identifiantRunActuel) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const indispoSheet = ss.getSheetByName("_Indispo_Runners");
  if (!indispoSheet) return ["TODO", ...listeRunners_()];

  const lastRow = indispoSheet.getLastRow();
  if (lastRow < 2) return ["TODO", ...listeRunners_()];

  const data = indispoSheet.getRange(2, 1, lastRow - 1, 5).getDisplayValues();
  return calculerRunnersDisponiblesDepuisCache(runInfo, identifiantRunActuel, data);
}

// Même logique que obtenirRunnersDisponibles, mais à partir d'un tableau d'indispo
// déjà lu en mémoire (utilisé par rafraichirTousLesMenusRunner pour éviter de relire
// _Indispo_Runners à chaque ligne/feuille).
function calculerRunnersDisponiblesDepuisCache(runInfo, identifiantRunActuel, indispoData) {
  const dispos = [...listeRunners_()];

  for (let i = 0; i < indispoData.length; i++) {
    const runnerIndispo = String(indispoData[i][0]).trim();
    const jourIndispo = String(indispoData[i][1]).trim().toLowerCase();
    const hDebStr = String(indispoData[i][2]).trim();
    const hFinStr = String(indispoData[i][3]).trim();
    const idCommentaire = String(indispoData[i][4]).trim();

    if (idCommentaire === identifiantRunActuel) continue;
    if (!runnerIndispo || !jourIndispo || !hDebStr || !hFinStr || !hDebStr.includes(":") || !hFinStr.includes(":")) continue;

    let idxJIndispo = runInfo.joursOrdre.indexOf(jourIndispo);
    if (idxJIndispo === -1) continue;

    const pDeb = hDebStr.split(":");
    const pFin = hFinStr.split(":");
    let mDeb = (parseInt(pDeb[0], 10) * 60) + parseInt(pDeb[1], 10);
    let mFin = (parseInt(pFin[0], 10) * 60) + parseInt(pFin[1], 10);

    if (mFin < mDeb) mFin += 1440;

    const indispoStartAbs = (idxJIndispo * 1440) + mDeb;
    const indispoFinAbs = (idxJIndispo * 1440) + mFin;

    if (runInfo.debutAbsolu < indispoFinAbs && runInfo.finAbsolu > indispoStartAbs) {
      const idxAEliminer = dispos.indexOf(runnerIndispo);
      if (idxAEliminer !== -1) {
        dispos.splice(idxAEliminer, 1);
      }
    }
  }
  return ["TODO", ...dispos];
}

function supprimerAncienneIndispo(commentaireID) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName("_Indispo_Runners");
  if (!sheet) return;
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return;

  // On récupère tout le bloc d'IDs d'un coup
  const range = sheet.getRange(2, 5, lastRow - 1, 1);
  const valeurs = range.getValues();

  // On cherche à l'envers et on supprime
  for (let i = valeurs.length - 1; i >= 0; i--) {
    if (String(valeurs[i][0]).trim() === commentaireID) {
      sheet.deleteRow(i + 2);
    }
  }
}

// ==========================================
// RECONSTRUCTION DE _Indispo_Runners (À LANCER MANUELLEMENT, après recopie du code)
// Menu Apps Script > Sélectionner "reconstruireIndispoRunners" > Exécuter
// Vide _Indispo_Runners (en-tête conservé), puis réinscrit une indispo pour chaque run
// qui a un runner affecté (≠ TODO) et des horaires PU/DO. Ne modifie aucune fiche.
// ==========================================
function reconstruireIndispoRunners() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const indispoSheet = ss.getSheetByName("_Indispo_Runners");
  if (!indispoSheet) return;

  const lastRow = indispoSheet.getLastRow();
  if (lastRow > 1) indispoSheet.deleteRows(2, lastRow - 1);

  const nbRows = LIGNE_FIN_RUNS - LIGNE_DEBUT_RUNS + 1;
  const largeur = COL_RUNNER - COL_TYPE_RUN + 1; // K à R
  let nb = 0;

  ss.getSheets().forEach(sheet => {
    const name = sheet.getName();
    if (name.startsWith("_") || name === "GLOBAL ARTISTES" || name === "AppsScript") return;

    const bloc = sheet.getRange(LIGNE_DEBUT_RUNS, COL_TYPE_RUN, nbRows, largeur).getDisplayValues();
    bloc.forEach((ligne, i) => {
      const row = LIGNE_DEBUT_RUNS + i;
      const runner = String(ligne[COL_RUNNER - COL_TYPE_RUN]).trim();
      const heurePU = String(ligne[COL_HORAIRE_PU - COL_TYPE_RUN]).trim();
      const heureDO = String(ligne[COL_HORAIRE_DO - COL_TYPE_RUN]).trim();
      if (!runner || runner === "TODO" || !heurePU || !heureDO) return;
      mettreAJourIndisponibiliteRunner(sheet, row);
      nb++;
    });
  });

  console.log("Reconstruction terminée : " + nb + " indispo(s) réinscrite(s).");
}

// ⚠️ Bug corrigé : ce nom ne correspondait pas à l'appel dans mettreAJourIndisponibiliteRunner
function convertirMinutesEnHHMM(minutesTotale) {
  let mins = minutesTotale;
  if (mins < 0) mins += 1440;
  let h = Math.floor(mins / 60) % 24;
  let m = Math.floor(mins % 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}