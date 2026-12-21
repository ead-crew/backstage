/**
 * PROTOTYPE 2027 - INSTALLATION DE LA TABLE RUNS
 * Crée / met à jour RUNS et ses référentiels (_Runners, _Lieux, _Trajets, _Indispos),
 * le menu et les déclencheurs installables. Ré-exécutable sans perte de données.
 */

function runsOnOpen() {
  SpreadsheetApp.getUi().createMenu("🚐 RUNS 2027")
    .addItem("➕ Nouveau run pour l'artiste affiché", "runsNouveauRunDepuisFiche")
    .addItem("🔄 Recalculer alertes et suggestions", "runsRecalculerForce")
    .addItem("🗓️ Générer le planning des runners", "runsGenererPlanning")
    .addSeparator()
    .addItem("🧭 Calculer les temps de trajet (Google Maps)", "runsCalculerTrajetsGoogleMaps")
    .addItem("📋 Brancher les fiches artistes sur RUNS", "runsInstallerVueDansFiches")
    .addItem("📦 Importer les runs 2026 depuis les fiches", "runsMigrerDepuisFiches")
    .addSeparator()
    .addItem("⚙️ Installer / réparer la structure", "runsInstaller")
    .addItem("⏱️ Installer les déclencheurs", "runsInstallerDeclencheurs")
    .addToUi();
}

function runsRecalculerForce() {
  runsRecalculer(true);
  SpreadsheetApp.getActiveSpreadsheet().toast("Alertes et suggestions recalculées", "RUNS", 3);
}

function runsInstallerDeclencheurs() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const handlers = ["runsOnEdit", "runsOnChange", "runsOnOpen"];
  ScriptApp.getProjectTriggers()
    .filter(t => handlers.indexOf(t.getHandlerFunction()) !== -1)
    .forEach(t => ScriptApp.deleteTrigger(t));

  ScriptApp.newTrigger("runsOnEdit").forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger("runsOnChange").forSpreadsheet(ss).onChange().create();
  ScriptApp.newTrigger("runsOnOpen").forSpreadsheet(ss).onOpen().create();

  SpreadsheetApp.getUi().alert(
    "Déclencheurs installés.\n\n⚠️ Pense à SUPPRIMER l'ancien déclencheur onChange (syncRecapRunsVersFiches) " +
    "dans Apps Script > Déclencheurs : il réécrirait les fiches artistes par-dessus la nouvelle vue."
  );
}

function runsInstaller() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const tzSheet = ss.getSpreadsheetTimeZone();
  const tzScript = Session.getScriptTimeZone();

  const runners = runsCreerReferentiel_(ss, RUNS_CFG.SHEET_RUNNERS,
    ["Nom", "Type", "Places véhicule", "Couleur", "Téléphone"], RUNS_RUNNERS_DEFAUT);
  runners.getRange("B2:B").setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInList(["Runner", "Externe", "A attribuer"], true).build());

  const lieux = runsCreerReferentiel_(ss, RUNS_CFG.SHEET_LIEUX, ["Lieu", "Adresse (ou coordonnées GPS)"], RUNS_LIEUX_DEFAUT);
  runsCreerReferentiel_(ss, RUNS_CFG.SHEET_INDISPOS, ["Runner", "Date", "De", "À", "Motif"], []);
  const indispos = ss.getSheetByName(RUNS_CFG.SHEET_INDISPOS);
  indispos.getRange("A2:A").setDataValidation(runsRegleListeDepuis_(runners, "A2:A"));
  indispos.getRange("B2:B").setNumberFormat("ddd dd/mm").setDataValidation(runsRegleDate_());
  indispos.getRange("C2:D").setNumberFormat("HH:mm");

  runsCreerMatriceTrajets_(ss, lieux);
  runsCreerTableRuns_(ss, runners, lieux);

  let message = "Structure RUNS installée.";
  if (tzSheet !== tzScript) {
    message += "\n\n⚠️ Fuseau du classeur (" + tzSheet + ") différent de celui du script (" + tzScript + "). " +
      "Mets les deux sur Europe/Paris (Fichier > Paramètres, et Apps Script > Paramètres du projet), sinon les heures seront décalées.";
  }
  SpreadsheetApp.getUi().alert(message);
}

function runsCreerReferentiel_(ss, nom, entetes, lignesDefaut) {
  let sheet = ss.getSheetByName(nom);
  if (!sheet) {
    sheet = ss.insertSheet(nom);
    sheet.getRange(1, 1, 1, entetes.length).setValues([entetes]).setFontWeight("bold").setBackground("#d9d9d9");
    if (lignesDefaut.length) sheet.getRange(2, 1, lignesDefaut.length, entetes.length).setValues(lignesDefaut);
    sheet.setFrozenRows(1);
    sheet.autoResizeColumns(1, entetes.length);
  }
  return sheet;
}

function runsCreerMatriceTrajets_(ss, lieuxSheet) {
  const lieux = lieuxSheet.getRange(2, 1, Math.max(lieuxSheet.getLastRow() - 1, 1), 1).getValues()
    .map(r => String(r[0]).trim()).filter(l => l && l !== "Autre");

  let sheet = ss.getSheetByName(RUNS_CFG.SHEET_TRAJETS);
  const existant = {};
  if (sheet) {
    const m = sheet.getDataRange().getValues();
    for (let i = 1; i < m.length; i++) {
      for (let j = 1; j < m[0].length; j++) {
        if (m[i][j] !== "") existant[m[i][0] + "→" + m[0][j]] = m[i][j];
      }
    }
    sheet.clear();
  } else {
    sheet = ss.insertSheet(RUNS_CFG.SHEET_TRAJETS);
  }

  const grille = [["Minutes (ligne → colonne)"].concat(lieux)];
  lieux.forEach(de => grille.push([de].concat(lieux.map(vers => de === vers ? 0 : (existant[de + "→" + vers] || "")))));
  sheet.getRange(1, 1, grille.length, grille[0].length).setValues(grille);
  sheet.getRange(1, 1, 1, grille[0].length).setFontWeight("bold").setBackground("#d9d9d9").setWrap(true);
  sheet.getRange(1, 1, grille.length, 1).setFontWeight("bold").setBackground("#d9d9d9");
  sheet.setFrozenRows(1);
  sheet.setFrozenColumns(1);
}

function runsCreerTableRuns_(ss, runners, lieux) {
  let sheet = ss.getSheetByName(RUNS_CFG.SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(RUNS_CFG.SHEET, 0);
  }
  if (sheet.getMaxColumns() < RUNS_NB_COLS) sheet.insertColumnsAfter(sheet.getMaxColumns(), RUNS_NB_COLS - sheet.getMaxColumns());
  if (sheet.getMaxRows() < 300) sheet.insertRowsAfter(sheet.getMaxRows(), 300 - sheet.getMaxRows());

  sheet.getRange(1, 1, 1, RUNS_NB_COLS).setValues([RUNS_ENTETES])
    .setFontWeight("bold").setBackground("#434343").setFontColor("#ffffff").setWrap(true);
  sheet.getRange(1, RUNS_COL.ID_ARTISTE, 1, RUNS_NB_COLS - RUNS_COL.ID_ARTISTE + 1).setBackground("#999999");
  sheet.setFrozenRows(1);
  sheet.setFrozenColumns(2);

  const max = sheet.getMaxRows() - 1;
  const col = c => sheet.getRange(2, c, max, 1);

  const listeArtistes = ss.getSheetByName(RUNS_CFG.SHEET_LISTE_ARTISTES);
  if (listeArtistes) col(RUNS_COL.ARTISTE).setDataValidation(runsRegleListeDepuis_(listeArtistes, "B2:B"));
  col(RUNS_COL.SENS).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(RUNS_CFG.SENS, true).build());
  col(RUNS_COL.DATE).setDataValidation(runsRegleDate_()).setNumberFormat("ddd dd/mm");
  col(RUNS_COL.PU).setNumberFormat("HH:mm");
  col(RUNS_COL.DO).setNumberFormat("HH:mm");
  col(RUNS_COL.LIEU_PU).setDataValidation(runsRegleListeDepuis_(lieux, "A2:A"));
  col(RUNS_COL.LIEU_DO).setDataValidation(runsRegleListeDepuis_(lieux, "A2:A"));
  col(RUNS_COL.RUNNER).setDataValidation(runsRegleListeDepuis_(runners, "A2:A"));
  col(RUNS_COL.STATUT).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(RUNS_CFG.STATUTS, true).build());
  col(RUNS_COL.DEBUT).setNumberFormat("ddd dd/mm HH:mm");
  col(RUNS_COL.FIN).setNumberFormat("ddd dd/mm HH:mm");
  col(RUNS_COL.MODIF).setNumberFormat("dd/mm HH:mm");
  sheet.getRange(2, RUNS_COL.ID_ARTISTE, max, RUNS_NB_COLS - RUNS_COL.ID_ARTISTE + 1).setBackground("#f3f3f3").setFontColor("#666666");
  sheet.getRange(2, RUNS_COL.ALERTE, max, 2).setWrap(true);

  sheet.setColumnWidth(RUNS_COL.ID, 80);
  sheet.setColumnWidth(RUNS_COL.ARTISTE, 170);
  [RUNS_COL.SENS, RUNS_COL.DATE, RUNS_COL.PU, RUNS_COL.DO, RUNS_COL.PAX, RUNS_COL.STATUT].forEach(c => sheet.setColumnWidth(c, 75));
  [RUNS_COL.LIEU_PU, RUNS_COL.LIEU_DO, RUNS_COL.COMMENTAIRE].forEach(c => sheet.setColumnWidth(c, 170));
  sheet.setColumnWidth(RUNS_COL.ALERTE, 280);
  sheet.setColumnWidth(RUNS_COL.SUGGESTION, 280);

  sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE)
    .filter(p => p.getDescription() === "RUNS calculé").forEach(p => p.remove());
  sheet.getRange(2, RUNS_COL.ID_ARTISTE, max, RUNS_NB_COLS_CALCULEES)
    .protect().setDescription("RUNS calculé").setWarningOnly(true);

  runsMiseEnFormeConditionnelle_(sheet, runners, max);
}

function runsMiseEnFormeConditionnelle_(sheet, runnersSheet, max) {
  const lignes = sheet.getRange(2, 1, max, RUNS_NB_COLS_SAISIE);
  const alertes = sheet.getRange(2, RUNS_COL.ALERTE, max, 1);
  const runnerCol = sheet.getRange(2, RUNS_COL.RUNNER, max, 1);
  const statutCol = sheet.getRange(2, RUNS_COL.STATUT, max, 1);
  const r = "$" + String.fromCharCode(64 + RUNS_COL.ALERTE) + "2";
  const s = "$" + String.fromCharCode(64 + RUNS_COL.STATUT) + "2";

  const regles = [
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied("=" + s + "=\"" + RUNS_CFG.STATUT_ANNULE + "\"")
      .setFontColor("#999999").setStrikethrough(true).setRanges([lignes]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied("=" + s + "=\"Terminé\"")
      .setBackground("#d9ead3").setRanges([lignes]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied("=REGEXMATCH(" + r + ",\"Conflit|indisponible\")")
      .setBackground("#f4cccc").setRanges([lignes, alertes]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied("=REGEXMATCH(" + r + ",\"Runner à attribuer\")")
      .setBackground("#fff2cc").setRanges([alertes]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo("En Route")
      .setBackground("#cfe2f3").setBold(true).setRanges([statutCol]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo("Artiste OK")
      .setBackground("#9fc5e8").setBold(true).setRanges([statutCol]).build()
  ];

  if (runnersSheet && runnersSheet.getLastRow() > 1) {
    runnersSheet.getRange(2, 1, runnersSheet.getLastRow() - 1, 4).getValues().forEach(([nom, type, , couleur]) => {
      if (!nom || type !== "Runner" || !couleur) return;
      regles.push(SpreadsheetApp.newConditionalFormatRule().whenTextEqualTo(String(nom))
        .setBackground(runsEclaircir_(String(couleur), 0.6)).setBold(true).setRanges([runnerCol]).build());
    });
  }

  sheet.setConditionalFormatRules(regles);
}

function runsRegleListeDepuis_(sheet, a1) {
  return SpreadsheetApp.newDataValidation().requireValueInRange(sheet.getRange(a1), true).setAllowInvalid(false).build();
}

function runsRegleDate_() {
  const dates = Object.values(RUNS_CFG.JOURS_FESTIVAL).map(d => new Date(d + "T00:00:00"));
  const min = new Date(Math.min.apply(null, dates) - 7 * 86400000);
  const max = new Date(Math.max.apply(null, dates) + 7 * 86400000);
  return SpreadsheetApp.newDataValidation().requireDateBetween(min, max).setAllowInvalid(false)
    .setHelpText("Date réelle du pick-up (double-clic pour le calendrier). Un pick-up à 02:00 dans la nuit de vendredi = samedi.")
    .build();
}

function runsEclaircir_(hex, ratio) {
  const m = hex.replace("#", "").match(/^([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  if (!m) return "#eeeeee";
  return "#" + [m[1], m[2], m[3]].map(c => {
    const v = Math.round(parseInt(c, 16) + (255 - parseInt(c, 16)) * ratio);
    return v.toString(16).padStart(2, "0");
  }).join("");
}

// ==========================================
// TEMPS DE TRAJET AUTOMATIQUES
// ==========================================

function runsCalculerTrajetsGoogleMaps() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const lieuxSheet = ss.getSheetByName(RUNS_CFG.SHEET_LIEUX);
  const sheet = ss.getSheetByName(RUNS_CFG.SHEET_TRAJETS);
  if (!lieuxSheet || !sheet) {
    SpreadsheetApp.getUi().alert("Lance d'abord ⚙️ Installer / réparer la structure.");
    return;
  }

  const adresses = {};
  lieuxSheet.getRange(2, 1, lieuxSheet.getLastRow() - 1, 2).getValues()
    .forEach(([lieu, adr]) => { if (lieu && adr) adresses[String(lieu).trim()] = String(adr).trim(); });

  const m = sheet.getDataRange().getValues();
  let calcules = 0, echecs = [];
  for (let i = 1; i < m.length; i++) {
    for (let j = 1; j < m[0].length; j++) {
      if (m[i][j] !== "" || i === j) continue;
      const de = adresses[m[i][0]], vers = adresses[m[0][j]];
      if (!de || !vers) continue;
      try {
        const res = Maps.newDirectionFinder().setOrigin(de).setDestination(vers)
          .setMode(Maps.DirectionFinder.Mode.DRIVING).getDirections();
        const secondes = res.routes[0].legs[0].duration.value;
        m[i][j] = Math.ceil(secondes / 60 / 5) * 5;
        calcules++;
        Utilities.sleep(150);
      } catch (err) {
        echecs.push(m[i][0] + " → " + m[0][j]);
      }
    }
  }
  sheet.getRange(1, 1, m.length, m[0].length).setValues(m);
  runsRecalculer(true);
  SpreadsheetApp.getUi().alert(calcules + " temps de trajet calculés (arrondis aux 5 min supérieures)." +
    (echecs.length ? "\n\nÉchecs (adresse à corriger dans _Lieux) :\n" + echecs.slice(0, 15).join("\n") : ""));
}
