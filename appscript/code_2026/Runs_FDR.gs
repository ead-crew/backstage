// ==========================================
// FEUILLES DE ROUTE RUNNERS
// ==========================================

function genererPlanningRunners() {
  const NOM_ONGLET = "_Recap Runs"; 
  const SEPARATEUR_FICHIER_UNIQUE = true; 
  const NOM_DOSSIER_CIBLE = "Feuilles de Route Runners"; 
  
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(NOM_ONGLET);
  if (!sheet) return;
  
  const dossierDestination = récupérerOuCréerDossierCible(ss.getId(), NOM_DOSSIER_CIBLE);
  const data = sheet.getDataRange().getValues();
  const headers = data[0].map(h => h.toString().trim().toLowerCase());
  
  const idxRunner = headers.indexOf("runner");
  const idxJour = headers.indexOf("jour pick-up"); 
  const idxHeurePU = headers.indexOf("horaire pick-up");
  const idxLieuPU = headers.indexOf("lieu pick-up");
  const idxHeureDO = headers.indexOf("horaire drop-off");
  const idxLieuDO = headers.indexOf("lieu drop-off");
  const idxArtiste = headers.indexOf("artiste");
  const idxStage = headers.indexOf("stage");
  const idxPax = headers.indexOf("nombre personne"); 
  const idxCommentaireRun = headers.indexOf("commentaire run"); 
  const idxTelephone = headers.indexOf("téléphone");
  
  const idxComGenRuns = headers.findIndex(h => h.includes("général") && h.includes("run"));
  const idxComGenLoges = headers.findIndex(h => h.includes("général") && h.includes("loge"));
  const idxComGenAutre = headers.findIndex(h => h.includes("général") && h.includes("autre"));
  
  if (idxRunner === -1 || idxJour === -1 || idxHeurePU === -1) return;

  let planning = {};

  for (let i = 1; i < data.length; i++) {
    let row = data[i];
    let runner = row[idxRunner];
    let jourInitial = row[idxJour];
    let celluleHeurePU = row[idxHeurePU];
    
    if (!runner || !jourInitial || !celluleHeurePU) continue;
    
    let heures = 0, minutes = 0, heureAffichage = "";
    if (celluleHeurePU instanceof Date) {
      heures = celluleHeurePU.getHours(); minutes = celluleHeurePU.getMinutes();
      heureAffichage = Utilities.formatDate(celluleHeurePU, Session.getScriptTimeZone(), "HH:mm");
    } else {
      let dezippeHeure = celluleHeurePU.toString().split(":");
      heures = parseInt(dezippeHeure[0], 10) || 0; minutes = parseInt(dezippeHeure[1], 10) || 0;
      heureAffichage = (heures < 10 ? "0" : "") + heures + ":" + (minutes < 10 ? "0" : "") + minutes;
    }
    
    let jourReel = jourInitial.toString().trim();
    if (heures >= 0 && heures < 5) {
      if (jourReel === "Samedi") jourReel = "Vendredi";
      else if (jourReel === "Dimanche") jourReel = "Samedi";
      else if (jourReel === "Lundi") jourReel = "Dimanche";
    }

    let heureDOAffichage = "";
    let celluleHeureDO = idxHeureDO !== -1 ? row[idxHeureDO] : null;
    if (celluleHeureDO) {
      if (celluleHeureDO instanceof Date) {
        heureDOAffichage = Utilities.formatDate(celluleHeureDO, Session.getScriptTimeZone(), "HH:mm");
      } else {
        let dezippeDO = celluleHeureDO.toString().split(":");
        heureDOAffichage = (parseInt(dezippeDO[0],10) < 10 ? "0" : "") + parseInt(dezippeDO[0],10) + ":" + (parseInt(dezippeDO[1],10) < 10 ? "0" : "") + parseInt(dezippeDO[1],10);
      }
    } else { heureDOAffichage = "--:--"; }

    if (!planning[runner]) planning[runner] = {};
    if (!planning[runner][jourReel]) planning[runner][jourReel] = [];

    planning[runner][jourReel].push({
      artiste: idxArtiste !== -1 ? row[idxArtiste] : "-",
      stage: idxStage !== -1 ? row[idxStage] : "-",
      heurePU: heureAffichage, lieuPU: idxLieuPU !== -1 ? row[idxLieuPU] : "-",
      heureDO: heureDOAffichage, lieuDO: idxLieuDO !== -1 ? row[idxLieuDO] : "-",
      pax: idxPax !== -1 ? row[idxPax] : "-", telephone: idxTelephone !== -1 ? row[idxTelephone] : "-",
      infoContact: "-", comRun: idxCommentaireRun !== -1 ? row[idxCommentaireRun] : "-",
      comGenRuns: idxComGenRuns !== -1 ? row[idxComGenRuns] : "",
      comGenLoges: idxComGenLoges !== -1 ? row[idxComGenLoges] : "",
      comGenAutre: idxComGenAutre !== -1 ? row[idxComGenAutre] : "",
      valeurTri: heures < 5 ? heures + 24 : heures 
    });
  }

  let doc, body;
  if (SEPARATEUR_FICHIER_UNIQUE) {
    doc = créerOuNettoyerDocDansDossier("Feuille de Route Globale - Runners", dossierDestination);
    body = doc.getBody(); configurerMarges1cm(body);
  }

  const ordreJours = ["Vendredi", "Samedi", "Dimanche"];

  for (let runner in planning) {
    if (!SEPARATEUR_FICHIER_UNIQUE) {
      doc = créerOuNettoyerDocDansDossier("Feuille de Route - " + runner, dossierDestination);
      body = doc.getBody(); configurerMarges1cm(body);
    } else if (body.getText() !== "") { body.appendPageBreak(); }

    let title = body.appendParagraph(runner.toUpperCase());
    title.setHeading(DocumentApp.ParagraphHeading.TITLE).setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    
    let tableAmd = body.appendTable([["Jour", "Début", "Fin"]]);
    tableAmd.getRow(0).getCell(0).getParentRow().setAttributes({[DocumentApp.Attribute.BACKGROUND_COLOR]: '#CCCCCC'});
    tableAmd.setColumnWidth(0, 100); tableAmd.setColumnWidth(1, 80); tableAmd.setColumnWidth(2, 80);

    ordreJours.forEach(jour => {
      if (planning[runner][jour]) {
        planning[runner][jour].sort((a, b) => a.valeurTri - b.valeurTri);
        let premierRun = planning[runner][jour][0].heurePU;
        let dernierRun = planning[runner][jour][planning[runner][jour].length - 1].heureDO !== "--:--" ? planning[runner][jour][planning[runner][jour].length - 1].heureDO : planning[runner][jour][planning[runner][jour].length - 1].heurePU;
        let rowAmd = tableAmd.appendTableRow();
        rowAmd.appendTableCell(jour); rowAmd.appendTableCell(premierRun); rowAmd.appendTableCell(dernierRun);
      }
    });

    body.appendParagraph(""); 

    ordreJours.forEach(jour => {
      if (!planning[runner][jour]) return;
      body.appendParagraph("📅 " + jour.toUpperCase()).setHeading(DocumentApp.ParagraphHeading.HEADING3);

      let headersMissions = ["Artiste", "Stage", "Horaire & Lieu Pick-up > Drop-off", "Nb pers.", "Téléphone", "Infos contact", "Commentaire Run", "Autre commentaire"];
      let tableMissions = body.appendTable([headersMissions]);
      tableMissions.getRow(0).setAttributes({[DocumentApp.Attribute.BACKGROUND_COLOR]: '#EFEFEF'});
      tableMissions.setColumnWidth(0, 65); tableMissions.setColumnWidth(1, 45); tableMissions.setColumnWidth(2, 145);
      tableMissions.setColumnWidth(3, 50); tableMissions.setColumnWidth(4, 60); tableMissions.setColumnWidth(5, 55);
      tableMissions.setColumnWidth(6, 60); tableMissions.setColumnWidth(7, 60);

      planning[runner][jour].forEach(run => {
        let trajetConcat = run.heurePU + " (" + run.lieuPU + ")\n> " + run.heureDO + " (" + run.lieuDO + ")";
        let autresComs = [run.comGenRuns, run.comGenLoges, run.comGenAutre].filter(c => c && c.toString().trim() !== "").join("\n");
        let rowMissions = tableMissions.appendTableRow();
        rowMissions.appendTableCell(run.artiste); rowMissions.appendTableCell(run.stage); rowMissions.appendTableCell(trajetConcat);
        rowMissions.appendTableCell(run.pax.toString()); rowMissions.appendTableCell(run.telephone); rowMissions.appendTableCell(run.infoContact);
        rowMissions.appendTableCell(run.comRun); rowMissions.appendTableCell(autresComs || "-");
      });
    });

    if (!SEPARATEUR_FICHIER_UNIQUE) doc.saveAndClose();
  }
  if (SEPARATEUR_FICHIER_UNIQUE) doc.saveAndClose();
}