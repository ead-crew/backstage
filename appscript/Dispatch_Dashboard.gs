/**
 * DASHBOARD RUNS (onglet _Dashboard Runs du classeur)
 * Une ligne par artiste, une colonne Arrivées et une colonne Départs (comme le dispatch de l'appli).
 * Reconstruit par le déclencheur 1 min après une écriture de l'appli ou une modification d'une fiche,
 * ou à la main par le menu 🚐 Dispatch. Les lignes 1 à 7 (titre, logo…) ne sont jamais touchées.
 *
 * ⚠️ Renomme l'ancienne fonction 2026 `reconstruireDashboardRuns` en `reconstruireDashboardRuns2026` :
 * celle d'ici la remplace, et le code 2026 qui l'appelait utilisera automatiquement la nouvelle disposition.
 */

const DASH_CFG = {
  SHEET: "_Dashboard Runs",
  LIGNE_GROUPES: 8,
  LIGNE_ENTETES: 9,
  ENTETES: ["Artistes", "Stage", "Jour", "Logement", "Arrivées", "Jour", "Départs",
    "CONTACT", "SHOW", "SOUNDCHECK", "GET IN FESTIVAL", "COMMENTAIRES RUNS", "COMMENTAIRES LOGES", "COMMENTAIRES AUTRES"],
  COL_ARR: 5,
  COL_DEP: 7,
  LARGEURS: [170, 110, 80, 170, 330, 80, 330, 220, 100, 100, 100, 220, 220, 220],
  // Pastille de couleur du runner (la couleur de _Runners la plus proche)
  PASTILLES: [["🔴", "#cc0000"], ["🟠", "#e69138"], ["🟡", "#f1c232"], ["🟢", "#6aa84f"], ["🔵", "#3c78d8"],
    ["🟣", "#8e7cc3"], ["🟤", "#7f6000"], ["⚫", "#000000"], ["⚪", "#ffffff"]]
};

function reconstruireDashboardRuns() {
  return dispConstruireDashboard();
}

function dispConstruireDashboard() {
  const ss = dispSs_();
  const d = typeof apiDonneesCompletes_ === "function" ? apiDonneesCompletes_() : dispGetData_();
  let sheet = ss.getSheetByName(DASH_CFG.SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(DASH_CFG.SHEET);
    sheet.getRange("C1").setValue("RUN ARTISTES").setFontWeight("bold").setFontSize(18);
  }

  const couleurs = {};
  d.runners.forEach(r => (couleurs[r.nom] = r.couleur));
  const parFiche = {};
  d.runs.forEach(r => r.artistes.forEach(a => (parFiche[a.sheet] = parFiche[a.sheet] || []).push(r)));
  const jours = d.jours.map(j => j.cle);

  const lignes = d.artistes.map(a => {
    const runs = (parFiche[a.sheet] || []).slice().sort((x, y) => (x.debutMs || 9e15) - (y.debutMs || 9e15));
    const jourArr = dashJour_(a.jourShow);
    const jourDep = dashJour_(jours[jours.indexOf(String(a.jourShow).toLowerCase().trim()) + 1] || "");
    const texte = (zone, jourColonne) => runs.filter(r => r.zone === zone)
      .map(r => dashTexteRun_(r, a.sheet, jourColonne, couleurs)).join("\n");
    return [a.nom, a.stage, jourArr, a.hotel, texte("arr", jourArr), jourDep, texte("dep", jourDep),
      a.contact, a.show, a.soundcheck, a.getIn, a.comRuns, a.comLoges, a.comAutres].map(v => (v === undefined || v === null ? "" : v));
  });

  const nbCol = DASH_CFG.ENTETES.length;
  const debut = DASH_CFG.LIGNE_GROUPES;
  const fin = Math.max(sheet.getMaxRows(), DASH_CFG.LIGNE_ENTETES + lignes.length);
  const largeur = Math.max(sheet.getMaxColumns(), nbCol);
  if (sheet.getMaxColumns() < nbCol) sheet.insertColumnsAfter(sheet.getMaxColumns(), nbCol - sheet.getMaxColumns());
  if (sheet.getMaxRows() < fin) sheet.insertRowsAfter(sheet.getMaxRows(), fin - sheet.getMaxRows());
  sheet.getRange(debut, 1, fin - debut + 1, largeur).breakApart().clear();

  const groupes = Array(nbCol).fill("");
  groupes[2] = "ARRIVÉE";
  groupes[5] = "DÉPART";
  groupes[7] = "INFOS";
  sheet.getRange(debut, 1, 1, nbCol).setValues([groupes]).setFontWeight("bold").setHorizontalAlignment("center");
  sheet.getRange(debut, 3, 1, 3).setBackground("#2f7a3a").setFontColor("#ffffff");
  sheet.getRange(debut, 6, 1, 2).setBackground("#b5651d").setFontColor("#ffffff");
  sheet.getRange(debut, 8, 1, nbCol - 7).setBackground("#434343").setFontColor("#ffffff");

  sheet.getRange(DASH_CFG.LIGNE_ENTETES, 1, 1, nbCol).setValues([DASH_CFG.ENTETES])
    .setFontWeight("bold").setBackground("#434343").setFontColor("#ffffff").setWrap(true).setVerticalAlignment("middle");
  sheet.getRange(DASH_CFG.LIGNE_ENTETES, 3, 1, 3).setBackground("#2f7a3a");
  sheet.getRange(DASH_CFG.LIGNE_ENTETES, 6, 1, 2).setBackground("#b5651d");

  if (lignes.length) {
    const corps = sheet.getRange(DASH_CFG.LIGNE_ENTETES + 1, 1, lignes.length, nbCol);
    corps.setValues(lignes).setWrap(true).setVerticalAlignment("top");
    sheet.getRange(DASH_CFG.LIGNE_ENTETES + 1, 1, lignes.length, 1).setFontWeight("bold");
    sheet.getRange(DASH_CFG.LIGNE_ENTETES + 1, DASH_CFG.COL_ARR, lignes.length, 1).setBackground("#f3faf3");
    sheet.getRange(DASH_CFG.LIGNE_ENTETES + 1, DASH_CFG.COL_DEP, lignes.length, 1).setBackground("#fdf6ee");
  }
  DASH_CFG.LARGEURS.forEach((l, i) => sheet.setColumnWidth(i + 1, l));
  sheet.setFrozenRows(DASH_CFG.LIGNE_ENTETES);
  sheet.setFrozenColumns(1);
  return { ok: true, artistes: lignes.length };
}

// « 11:00 ✈️ Aéroport Nantes ➔ 11:30 🏨 St James || Nb : 1 || commentaire || Runner : 🔵 Runner 2 » (format 2026)
function dashTexteRun_(r, sheet, jourColonne, couleurs) {
  const autres = r.artistes.filter(a => a.sheet !== sheet).map(a => a.nom);
  const prefixe = r.statut === "Run annulé" ? "🚫 ANNULÉ " : r.statut === "Terminé" ? "✅ " : "";
  const jour = r.jour && dashJour_(r.jour) !== jourColonne ? dashJour_(r.jour).slice(0, 3) + " " : "";
  const morceaux = [prefixe + jour + (r.pu || "--:--") + " " + (r.lieuPu || "?") + " ➔ " + (r.do ? r.do + " " : "") + (r.lieuDo || "?")];
  if (r.pax) morceaux.push("Nb : " + r.pax);
  if (autres.length) morceaux.push("avec " + autres.join(", "));
  if (r.commentaire) morceaux.push(String(r.commentaire).replace(/\s*\n\s*/g, " "));
  const vide = !r.runner || r.runner === DISP_CFG.RUNNER_A_ATTRIBUER;
  morceaux.push("Runner : " + (vide ? "⚠️ à attribuer" : dashPastille_(couleurs[r.runner]) + " " + r.runner));
  if (r.statut && ["En Route", "Artiste OK"].indexOf(r.statut) !== -1) morceaux.push(r.statut);
  return morceaux.join(" || ");
}

function dashJour_(jour) {
  const j = String(jour || "").trim();
  return j ? j.charAt(0).toUpperCase() + j.slice(1).toLowerCase() : "";
}

function dashPastille_(hex) {
  const rgb = h => {
    const m = String(h || "").match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
    return m ? [1, 2, 3].map(i => parseInt(m[i], 16)) : null;
  };
  const c = rgb(hex);
  if (!c) return "⚪";
  let meilleur = DASH_CFG.PASTILLES[0];
  let distance = Infinity;
  DASH_CFG.PASTILLES.forEach(p => {
    const q = rgb(p[1]);
    const dist = q.reduce((s, v, i) => s + (v - c[i]) ** 2, 0);
    if (dist < distance) { distance = dist; meilleur = p; }
  });
  return meilleur[0];
}

// Menu 🚐 Dispatch
function dispReconstruireDashboardMenu() {
  const res = dispConstruireDashboard();
  SpreadsheetApp.getUi().alert("_Dashboard Runs reconstruit : " + res.artistes + " artistes.");
}
