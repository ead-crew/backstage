/**
 * PROTOTYPE 2027 - IMPORT DES RUNS SAISIS DANS LES FICHES ARTISTES (FORMAT 2026)
 * Convertit "jour du show + heure + [J-1] + règle après minuit" en vraie date de pick-up.
 * Les runs importés gardent leur runner et leur statut ; à relire ensuite dans RUNS.
 */

function runsMigrerDepuisFiches() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const ui = SpreadsheetApp.getUi();
  const runsSheet = ss.getSheetByName(RUNS_CFG.SHEET);
  if (!runsSheet) {
    ui.alert("Lance d'abord ⚙️ Installer / réparer la structure.");
    return;
  }
  if (runsSheet.getLastRow() > 1) {
    const rep = ui.alert("RUNS contient déjà des lignes", "Ajouter quand même les runs des fiches à la suite ?", ui.ButtonSet.YES_NO);
    if (rep !== ui.Button.YES) return;
  }

  const nbLignes = RUNS_CFG.FICHE_DERNIERE_LIGNE - RUNS_CFG.FICHE_PREMIERE_LIGNE + 1;
  const lignes = [];
  const ignores = [];

  runsOngletsArtistes_(ss).forEach(sheet => {
    const premiereCellule = sheet.getRange(RUNS_CFG.FICHE_PREMIERE_LIGNE, RUNS_CFG.FICHE_PREMIERE_COLONNE);
    if (premiereCellule.getFormula()) return;

    const nom = String(sheet.getRange("B3").getValue()).trim();
    const jourShow = String(sheet.getRange("B9").getValue()).trim().toLowerCase();
    const bloc = sheet.getRange(RUNS_CFG.FICHE_PREMIERE_LIGNE, RUNS_CFG.FICHE_PREMIERE_COLONNE, nbLignes, 9).getDisplayValues();

    bloc.forEach((r, i) => {
      const [sens, pu, lieuPu, dropOff, lieuDo, pax, statut, runner, commentaire] = r.map(v => String(v).trim());
      if (!sens && !pu && !lieuPu) return;

      const date = runsDateDepuisRegle2026_(jourShow, sens, pu, commentaire);
      if (!date) ignores.push(sheet.getName() + " ligne " + (RUNS_CFG.FICHE_PREMIERE_LIGNE + i));

      lignes.push([
        "", nom, runsNormaliserSens_(sens), date || "", pu, lieuPu, dropOff, lieuDo,
        Number(pax) || "", runner || RUNS_CFG.RUNNER_A_ATTRIBUER, statut || RUNS_CFG.STATUTS[0], "",
        commentaire.replace(/\[j-1\]/ig, "").trim()
      ]);
    });
  });

  if (!lignes.length) {
    ui.alert("Aucun run trouvé dans les fiches (ou fiches déjà branchées sur RUNS).");
    return;
  }

  const debut = runsSheet.getLastRow() + 1;
  runsSheet.getRange(debut, 1, lignes.length, RUNS_NB_COLS_SAISIE).setValues(lignes);
  runsRecalculer(true);

  ui.alert(lignes.length + " runs importés dans RUNS.\n\n" +
    "À vérifier en priorité : les départs du soir (l'ancienne règle mettait tous les départs au lendemain du show)." +
    (ignores.length ? "\n\nSans date (jour du show inconnu) :\n" + ignores.slice(0, 15).join("\n") : ""));
}

// Reproduit la logique 2026 : base = jour du show (-1 si [J-1]) ; arrivée avant 06:00 = lendemain ; départ = lendemain.
function runsDateDepuisRegle2026_(jourShow, sens, pu, commentaire) {
  const ordre = ["jeudi", "vendredi", "samedi", "dimanche", "lundi"];
  let idx = ordre.findIndex(j => jourShow.indexOf(j) !== -1);
  if (idx === -1) return null;

  if (/\[j-1\]/i.test(commentaire)) idx -= 1;
  const sensMin = sens.toLowerCase();
  const minutes = runsParseHeure_(pu);
  if (sensMin.startsWith("dép") || sensMin.startsWith("dep")) idx += 1;
  else if (minutes !== null && minutes < RUNS_CFG.HEURE_DEBUT_JOURNEE * 60) idx += 1;

  const iso = RUNS_CFG.JOURS_FESTIVAL[ordre[idx]];
  return iso ? new Date(iso + "T00:00:00") : null;
}

function runsNormaliserSens_(sens) {
  const s = sens.toLowerCase();
  if (s.startsWith("arr")) return "Arrivée";
  if (s.startsWith("dép") || s.startsWith("dep")) return "Départ";
  return sens;
}
