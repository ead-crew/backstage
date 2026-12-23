/**
 * DISPATCH WEB - INSTALLATION
 * Menu, référentiels (_Runners, _Lieux, _Trajets, _Indispos), colonnes V:X des fiches,
 * IDs stables des runs existants, déclencheurs, temps de trajet Google Maps.
 * Ré-exécutable sans perte de données.
 */

function dispOnOpen() {
  SpreadsheetApp.getUi().createMenu("🚐 Dispatch")
    .addItem("🧭 Calculer les temps de trajet (Google Maps)", "dispCalculerTrajetsGoogleMaps")
    .addItem("📋 Reconstruire _Dashboard Runs", "dispReconstruireDashboardMenu")
    .addItem("🚗 Export immatriculations (Doc + PDF)", "expImmatriculationsMenu")
    .addItem("🍽️ Export repas par jour (Doc + PDF)", "expRepasMenu")
    .addSeparator()
    .addItem("👤 Générer les codes des comptes de l'appli", "apiGenererCodes")
    .addItem("🔔 Configurer les notifications", "apiConfigurerNotifs")
    .addItem("🔗 Relier la base de données (hôtels, contacts crew)", "logRelierBdd")
    .addItem("🔄 Renvoyer toutes les fiches vers l'appli", "syncImporterRiders")
    .addItem("⏱️ Installer le déclencheur de synchro", "syncInstallerDeclencheur")
    .addItem("🧾 Heures et pax en texte (fiches)", "syncFormatsMenu")
    .addSeparator()
    .addItem("⚙️ Installer / réparer", "dispInstaller")
    .addToUi();
}

function dispInstaller() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const props = PropertiesService.getScriptProperties();
  props.setProperty(DISP_PROP_SS, ss.getId());

  const runners = dispCreerReferentiel_(ss, DISP_CFG.SHEET_RUNNERS,
    ["Nom", "Type", "Places véhicule", "Couleur", "Téléphone"], DISP_RUNNERS_DEFAUT);
  runners.getRange("B2:B").setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInList(["Runner", "Externe", "A attribuer"], true).build());
  [[DISP_CFG.RUNNERS_COL_PLAQUE, "Immatriculation"], [DISP_CFG.RUNNERS_COL_MODELE, "Véhicule"]].forEach(([col, titre]) => {
    const cellule = runners.getRange(1, col);
    if (!String(cellule.getValue()).trim()) cellule.setValue(titre).setFontWeight("bold").setBackground("#d9d9d9");
  });

  const lieux = dispCreerReferentiel_(ss, DISP_CFG.SHEET_LIEUX, ["Lieu", "Adresse (ou coordonnées GPS)"], DISP_LIEUX_DEFAUT);
  const indispos = dispCreerReferentiel_(ss, DISP_CFG.SHEET_INDISPOS, ["Runner", "Date", "De", "À", "Motif"], []);
  indispos.getRange("A2:A").setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInRange(runners.getRange("A2:A"), true).setAllowInvalid(false).build());
  indispos.getRange("B2:B").setNumberFormat("ddd dd/mm");
  indispos.getRange("C2:D").setNumberFormat("HH:mm");
  dispCreerMatriceTrajets_(ss, lieux);

  const rapport = dispPreparerFiches_(ss);
  if (typeof apiInstallerComptes_ === "function") apiInstallerComptes_(ss);
  dispInstallerDeclencheurs_(ss);
  dispIncrementerVersion_();

  let message = "Dispatch installé.\n\n" + rapport.ok + " fiches prêtes, " + rapport.ids + " runs ont reçu un ID (colonne V).";
  if (rapport.ignorees.length) {
    message += "\n\n⚠️ Fiches ignorées (colonnes V:X déjà utilisées) :\n" + rapport.ignorees.join("\n");
  }
  if (ss.getSpreadsheetTimeZone() !== Session.getScriptTimeZone()) {
    message += "\n\n⚠️ Fuseau du classeur (" + ss.getSpreadsheetTimeZone() + ") différent de celui du script (" +
      Session.getScriptTimeZone() + "). Mets les deux sur Europe/Paris.";
  }
  message += "\n\n⚠️ Supprime l'ancien déclencheur onChange « syncRecapRunsVersFiches » s'il existe " +
    "(Apps Script > Déclencheurs) : il recopie _Recap Runs dans les fiches par position de ligne.";
  SpreadsheetApp.getUi().alert(message);
}

function dispCreerReferentiel_(ss, nom, entetes, lignesDefaut) {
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

function dispCreerMatriceTrajets_(ss, lieuxSheet) {
  const lieux = lieuxSheet.getRange(2, 1, Math.max(lieuxSheet.getLastRow() - 1, 1), 1).getValues()
    .map(r => String(r[0]).trim()).filter(l => l && l !== "Autre");

  let sheet = ss.getSheetByName(DISP_CFG.SHEET_TRAJETS);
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
    sheet = ss.insertSheet(DISP_CFG.SHEET_TRAJETS);
  }

  const grille = [["Minutes (ligne → colonne)"].concat(lieux)];
  lieux.forEach(de => grille.push([de].concat(lieux.map(vers => de === vers ? 0 : (existant[de + "→" + vers] || "")))));
  sheet.getRange(1, 1, grille.length, grille[0].length).setValues(grille);
  sheet.getRange(1, 1, 1, grille[0].length).setFontWeight("bold").setBackground("#d9d9d9").setWrap(true);
  sheet.getRange(1, 1, grille.length, 1).setFontWeight("bold").setBackground("#d9d9d9");
  sheet.setFrozenRows(1);
  sheet.setFrozenColumns(1);
}

// En-têtes V16:X16 et IDs des runs déjà saisis. Une fiche dont V:X contient autre chose est laissée intacte.
function dispPreparerFiches_(ss) {
  const F = DISP_CFG.FICHE;
  const nb = F.DERNIERE_LIGNE - F.PREMIERE_LIGNE + 1;
  const rapport = { ok: 0, ids: 0, ignorees: [] };

  dispOngletsArtistes_(ss).forEach(sheet => {
    const idArtiste = String(sheet.getRange(DISP_CFG.CELL_ID_ARTISTE).getDisplayValue()).trim();
    if (!idArtiste) return;
    if (sheet.getMaxColumns() < F.JOUR_FORCE) sheet.insertColumnsAfter(sheet.getMaxColumns(), F.JOUR_FORCE - sheet.getMaxColumns());

    const entete = sheet.getRange(F.PREMIERE_LIGNE - 1, F.ID, 1, 3);
    const enteteActuel = entete.getDisplayValues()[0].join("");
    const bloc = sheet.getRange(F.PREMIERE_LIGNE, F.SENS, nb, DISP_NB_COLS_LIGNE).getDisplayValues();
    const prefixe = idArtiste + "-R";
    const etranger = bloc.some(v => {
      const id = String(v[F.ID - F.SENS]).trim();
      return id && id.indexOf(prefixe) !== 0;
    });
    if ((enteteActuel && enteteActuel !== "ID RunRun partagéJour forcé") || etranger) {
      rapport.ignorees.push(sheet.getName());
      return;
    }

    entete.setValues([["ID Run", "Run partagé", "Jour forcé"]]).setFontWeight("bold").setBackground("#d9d9d9");
    const ids = bloc.map(v => String(v[F.ID - F.SENS]).trim());
    bloc.forEach((v, i) => {
      const rempli = [F.SENS, F.PU, F.LIEU_PU].some(c => String(v[c - F.SENS]).trim());
      if (rempli && !ids[i]) {
        ids[i] = dispNouvelId_(idArtiste, ids);
        rapport.ids++;
      }
    });
    sheet.getRange(F.PREMIERE_LIGNE, F.ID, nb, 1).setValues(ids.map(id => [id]));
    sheet.getRange(F.PREMIERE_LIGNE, F.ID, nb, 3).setFontColor("#999999");
    sheet.getRange(F.PREMIERE_LIGNE, F.JOUR_FORCE, nb, 1).setDataValidation(SpreadsheetApp.newDataValidation()
      .requireValueInList(Object.keys(DISP_CFG.JOURS_FESTIVAL), true).build());

    // Case « préparé » des produits (colonne E), seulement si la colonne est vide ou déjà en cases à cocher.
    const fait = sheet.getRange(F.PREMIERE_LIGNE, DISP_CFG.RIDER.FAIT, nb, 1);
    const enteteFait = sheet.getRange(F.PREMIERE_LIGNE - 1, DISP_CFG.RIDER.FAIT);
    const libre = fait.getDisplayValues().every(v => /^(|true|false|vrai|faux)$/i.test(String(v[0]).trim()));
    if (libre && /^(|Prêt)$/.test(String(enteteFait.getDisplayValue()).trim())) {
      enteteFait.setValue("Prêt").setFontWeight("bold");
      fait.insertCheckboxes();
    }
    // Identifiant stable des produits (colonne J, masquée) : Sync_Serveur.gs.
    if (typeof syncPreparerFiche_ === "function") syncPreparerFiche_(sheet);
    rapport.ok++;
  });
  return rapport;
}

function dispInstallerDeclencheurs_(ss) {
  const handlers = ["dispOnEdit", "dispOnChange", "dispOnOpen", "dispRafraichirSiBesoin", "apiRappels", "syncPasseriodique"];
  ScriptApp.getProjectTriggers()
    .filter(t => handlers.indexOf(t.getHandlerFunction()) !== -1)
    .forEach(t => ScriptApp.deleteTrigger(t));

  ScriptApp.newTrigger("dispOnEdit").forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger("dispOnChange").forSpreadsheet(ss).onChange().create();
  ScriptApp.newTrigger("dispOnOpen").forSpreadsheet(ss).onOpen().create();
  ScriptApp.newTrigger("dispRafraichirSiBesoin").timeBased().everyMinutes(1).create();
  if (typeof apiRappels === "function") ScriptApp.newTrigger("apiRappels").timeBased().everyMinutes(5).create();
  // Synchro (Sync_Serveur.gs) : toutes les minutes, vide la file des modifications des fiches ; toutes les 5 min,
  // écrit dans les fiches ce que l'appli a changé.
  ScriptApp.newTrigger("syncPasseriodique").timeBased().everyMinutes(1).create();
}

// ==========================================
// TEMPS DE TRAJET AUTOMATIQUES
// ==========================================

function dispCalculerTrajetsGoogleMaps() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const lieuxSheet = ss.getSheetByName(DISP_CFG.SHEET_LIEUX);
  const sheet = ss.getSheetByName(DISP_CFG.SHEET_TRAJETS);
  if (!lieuxSheet || !sheet) {
    SpreadsheetApp.getUi().alert("Lance d'abord ⚙️ Installer / réparer.");
    return;
  }

  const adresses = {};
  lieuxSheet.getRange(2, 1, lieuxSheet.getLastRow() - 1, 2).getValues()
    .forEach(([lieu, adr]) => { if (lieu && adr) adresses[String(lieu).trim()] = String(adr).trim(); });

  const m = sheet.getDataRange().getValues();
  let calcules = 0;
  const echecs = [];
  for (let i = 1; i < m.length; i++) {
    for (let j = 1; j < m[0].length; j++) {
      if (m[i][j] !== "" || i === j) continue;
      const de = adresses[m[i][0]], vers = adresses[m[0][j]];
      if (!de || !vers) continue;
      try {
        const res = Maps.newDirectionFinder().setOrigin(de).setDestination(vers)
          .setMode(Maps.DirectionFinder.Mode.DRIVING).getDirections();
        m[i][j] = Math.ceil(res.routes[0].legs[0].duration.value / 60 / 5) * 5;
        calcules++;
        Utilities.sleep(150);
      } catch (err) {
        echecs.push(m[i][0] + " → " + m[0][j]);
      }
    }
  }
  sheet.getRange(1, 1, m.length, m[0].length).setValues(m);
  dispIncrementerVersion_();
  SpreadsheetApp.getUi().alert(calcules + " temps de trajet calculés (arrondis aux 5 min supérieures)." +
    (echecs.length ? "\n\nÉchecs (adresse à corriger dans _Lieux) :\n" + echecs.slice(0, 15).join("\n") : ""));
}
