/**
 * PROTOTYPE 2027 - VUES GÉNÉRÉES DEPUIS RUNS
 * - Bloc RUNS des fiches artistes (K17:T67) remplacé par une formule FILTER (lecture seule, toujours à jour)
 * - Raccourci "nouveau run" depuis une fiche
 * - Planning visuel des runners (une ligne par runner, créneaux de 15 min, 06:00 → 06:00)
 */

// ==========================================
// FICHES ARTISTES
// ==========================================

function runsInstallerVueDansFiches() {
  const ui = SpreadsheetApp.getUi();
  const rep = ui.alert("Brancher les fiches sur RUNS",
    "Le bloc RUNS (K17:T67) de chaque fiche artiste va être vidé puis remplacé par une vue automatique de l'onglet RUNS.\n\n" +
    "Si tu veux garder les runs déjà saisis dans les fiches, lance d'abord 📦 Importer les runs 2026.\n\nContinuer ?", ui.ButtonSet.YES_NO);
  if (rep !== ui.Button.YES) return;

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let nb = 0;
  runsOngletsArtistes_(ss).forEach(sheet => {
    const nbLignes = RUNS_CFG.FICHE_DERNIERE_LIGNE - RUNS_CFG.FICHE_PREMIERE_LIGNE + 1;
    const bloc = sheet.getRange(RUNS_CFG.FICHE_PREMIERE_LIGNE, RUNS_CFG.FICHE_PREMIERE_COLONNE, nbLignes, RUNS_CFG.FICHE_NB_COLONNES);
    bloc.clearContent().clearDataValidations().clearNote();

    sheet.getRange(RUNS_CFG.FICHE_PREMIERE_LIGNE - 1, RUNS_CFG.FICHE_PREMIERE_COLONNE, 1, RUNS_CFG.FICHE_NB_COLONNES).setValues([[
      "Sens", "Pick-up", "Lieu pick-up", "Drop-off", "Lieu drop-off", "Pax", "Statut", "Runner", "Commentaire", "ID Run"
    ]]);

    sheet.getRange(RUNS_CFG.FICHE_PREMIERE_LIGNE, RUNS_CFG.FICHE_PREMIERE_COLONNE).setFormula(runsFormuleVueFiche_());
    sheet.getRange(RUNS_CFG.FICHE_PREMIERE_LIGNE, RUNS_CFG.FICHE_PREMIERE_COLONNE + 1, nbLignes, 1).setNumberFormat("ddd HH:mm");
    sheet.getRange(RUNS_CFG.FICHE_PREMIERE_LIGNE, RUNS_CFG.FICHE_PREMIERE_COLONNE + 3, nbLignes, 1).setNumberFormat("ddd HH:mm");

    sheet.getProtections(SpreadsheetApp.ProtectionType.RANGE)
      .filter(p => p.getDescription() === "Vue RUNS").forEach(p => p.remove());
    bloc.protect().setDescription("Vue RUNS").setWarningOnly(true);
    nb++;
  });

  ui.alert(nb + " fiches branchées. Les runs se saisissent maintenant dans l'onglet RUNS (ou via ➕ depuis une fiche).");
}

// setFormula attend toujours la syntaxe anglaise (virgules), quelle que soit la langue du classeur.
function runsFormuleVueFiche_() {
  const c = l => "RUNS!" + l + "2:" + l;
  const colonnes = ["C", "O", "F", "P", "H", "I", "K", "J", "M", "A"].map(c).join(",");
  return "=IFERROR(SORT(FILTER({" + colonnes + "}," + c("N") + "=$B$4),2,TRUE),\"\")";
}

function runsNouveauRunDepuisFiche() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const fiche = ss.getActiveSheet();
  if (fiche.getName().startsWith("_") || RUNS_CFG.ONGLETS_EXCLUS.indexOf(fiche.getName()) !== -1) {
    SpreadsheetApp.getUi().alert("Ouvre d'abord la fiche d'un artiste.");
    return;
  }

  const nom = String(fiche.getRange("B3").getValue()).trim();
  const jour = String(fiche.getRange("B9").getValue()).trim().toLowerCase();
  const dateIso = RUNS_CFG.JOURS_FESTIVAL[jour];

  const runs = ss.getSheetByName(RUNS_CFG.SHEET);
  const ligne = runs.getLastRow() + 1;
  runs.getRange(ligne, RUNS_COL.ARTISTE).setValue(nom);
  if (dateIso) runs.getRange(ligne, RUNS_COL.DATE).setValue(new Date(dateIso + "T00:00:00"));
  runs.getRange(ligne, RUNS_COL.RUNNER).setValue(RUNS_CFG.RUNNER_A_ATTRIBUER);
  runs.getRange(ligne, RUNS_COL.STATUT).setValue(RUNS_CFG.STATUTS[0]);

  runs.activate();
  runs.getRange(ligne, RUNS_COL.SENS).activate();
  runsRecalculer(true);
}

function runsOngletsArtistes_(ss) {
  return ss.getSheets().filter(s => {
    const n = s.getName();
    if (n.startsWith("_") || RUNS_CFG.ONGLETS_EXCLUS.indexOf(n) !== -1) return false;
    return String(s.getRange("B4").getValue()).trim() !== "";
  });
}

// ==========================================
// PLANNING RUNNERS
// ==========================================

function runsGenererPlanning() {
  runsRecalculer(true);

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const source = ss.getSheetByName(RUNS_CFG.SHEET);
  const n = source.getLastRow() - 1;
  if (n < 1) return;

  const range = source.getRange(2, 1, n, RUNS_NB_COLS_SAISIE);
  const refs = runsChargerReferentiels_(ss);
  const runs = runsAnalyser_(runsLireLignes_(range.getValues(), range.getDisplayValues(), refs), refs)
    .filter(r => r && r.debut && r.fin && r.statut !== RUNS_CFG.STATUT_ANNULE);

  const internes = Object.keys(refs.runners).filter(nm => refs.runners[nm].type === "Runner");
  const jours = Array.from(new Set(runs.map(r => runsJourFestival_(r.debut)))).sort();

  const PAS = 15;
  const NB_CRENEAUX = 24 * 60 / PAS;
  const largeur = NB_CRENEAUX + 1;
  const vide = () => new Array(largeur).fill("");
  const valeurs = [], fonds = [], notes = [], gras = [];
  const pousser = (v, f, nt, g) => { valeurs.push(v); fonds.push(f); notes.push(nt); gras.push(g); };

  jours.forEach(jour => {
    const [y, m, d] = jour.split("-").map(Number);
    const debutJour = new Date(y, m - 1, d, RUNS_CFG.HEURE_DEBUT_JOURNEE, 0);
    const duJour = runs.filter(r => runsJourFestival_(r.debut) === jour);

    const titre = vide();
    titre[0] = "📅 " + RUNS_JOURS_COURTS[debutJour.getDay()].toUpperCase() + " " +
      String(d).padStart(2, "0") + "/" + String(m).padStart(2, "0") + "  (" + duJour.length + " runs)";
    pousser(titre, new Array(largeur).fill("#434343"), vide(), new Array(largeur).fill("bold"));

    const heures = vide();
    heures[0] = "Runner";
    for (let k = 0; k < NB_CRENEAUX; k += 60 / PAS) {
      heures[k + 1] = String((RUNS_CFG.HEURE_DEBUT_JOURNEE + k * PAS / 60) % 24).padStart(2, "0") + "h";
    }
    pousser(heures, new Array(largeur).fill("#d9d9d9"), vide(), new Array(largeur).fill("bold"));

    const lignes = internes.map(nom => ({ label: nom, couleur: refs.runners[nom].couleur, runs: duJour.filter(r => r.runner === nom) }));

    // Les runs sans runner sont répartis sur des lignes "À attribuer" pour ne pas se masquer entre eux.
    const couloirs = [];
    duJour.filter(r => !refs.runners[r.runner] || refs.runners[r.runner].type !== "Runner")
      .sort((a, b) => a.debut - b.debut)
      .forEach(r => {
        let c = couloirs.find(l => l.finMax <= r.debut);
        if (!c) { c = { runs: [], finMax: 0 }; couloirs.push(c); }
        c.runs.push(r);
        c.finMax = r.fin;
      });
    couloirs.forEach((c, i) => lignes.push({
      label: (i === 0 ? "🔴 À attribuer / externe" : ""), couleur: "#bbbbbb", runs: c.runs
    }));

    lignes.forEach(l => {
      const v = vide(), f = new Array(largeur).fill("#ffffff"), nt = vide(), g = new Array(largeur).fill("normal");
      v[0] = l.label; f[0] = "#f3f3f3"; g[0] = "bold";
      l.runs.forEach(r => {
        const i0 = Math.max(0, Math.floor((r.debut - debutJour) / 60000 / PAS));
        const i1 = Math.min(NB_CRENEAUX, Math.max(i0 + 1, Math.ceil((r.fin - debutJour) / 60000 / PAS)));
        const couleur = r.conflit ? "#e06666" : runsEclaircir_(l.couleur, 0.35);
        for (let k = i0; k < i1; k++) f[k + 1] = couleur;
        v[i0 + 1] = (r.conflit ? "⚠️ " : "") + r.artiste;
        g[i0 + 1] = "bold";
        nt[i0 + 1] = [
          r.id + " · " + r.artiste,
          runsFormatDate_(r.debut) + " " + r.lieuPu,
          "→ " + runsFormatDate_(r.fin) + " " + r.lieuDo,
          r.pax + " pax · " + (r.runner || "sans runner") + " · " + r.statut,
          r.alertes.join("\n")
        ].filter(Boolean).join("\n");
      });
      pousser(v, f, nt, g);
    });

    pousser(vide(), new Array(largeur).fill("#ffffff"), vide(), new Array(largeur).fill("normal"));
  });

  let sheet = ss.getSheetByName(RUNS_CFG.SHEET_PLANNING);
  if (!sheet) sheet = ss.insertSheet(RUNS_CFG.SHEET_PLANNING);
  sheet.clear();
  sheet.clearNotes();
  if (sheet.getMaxColumns() < largeur) sheet.insertColumnsAfter(sheet.getMaxColumns(), largeur - sheet.getMaxColumns());
  if (!valeurs.length) return;
  if (sheet.getMaxRows() < valeurs.length) sheet.insertRowsAfter(sheet.getMaxRows(), valeurs.length - sheet.getMaxRows());

  const cible = sheet.getRange(1, 1, valeurs.length, largeur);
  cible.setValues(valeurs).setBackgrounds(fonds).setNotes(notes).setFontWeights(gras)
    .setFontSize(8).setWrap(false).setVerticalAlignment("middle");
  valeurs.forEach((row, i) => {
    if (String(row[0]).startsWith("📅")) sheet.getRange(i + 1, 1, 1, largeur).setFontColor("#ffffff").setFontSize(10);
  });
  sheet.setColumnWidth(1, 150);
  sheet.setColumnWidths(2, NB_CRENEAUX, 14);
  sheet.setFrozenColumns(1);
  sheet.activate();
}
