// ==========================================
// CONFIGURATION GLOBALE
// ==========================================
const NOM_DOSSIER_IMAGES = "Liste_Artistes_Images";
const NOM_DOSSIER_RIDERS = "Riders Artistes - Check-In";

/**
 * OPTION 1 : Génère rapidement TOUS les fichiers individuels (Solo) un par un
 */
function générerTousLesRidersSolo() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheets = ss.getSheets();
  const dossierDestination = récupérerOuCréerDossierCible(ss.getId(), NOM_DOSSIER_RIDERS);
  
  let compteur = 0;
  
  sheets.forEach(sheet => {
    let nomOnglet = sheet.getName();
    
    // SÉCURITÉ : On ignore TOUS les onglets qui commencent par "_"
    if (nomOnglet.startsWith("_")) {
      Logger.log("Onglet technique ignoré : " + nomOnglet);
      return; 
    }
    
    let artiste = extraireDonnéesFicheArtiste(sheet);
    if (artiste && artiste.nom) {
      const docSolo = créerOuNettoyerDocDansDossier("Rider - " + artiste.nom, dossierDestination);
      const bodySolo = docSolo.getBody();
      configurerMarges1cm(bodySolo);
      
      construireRiderArtiste(bodySolo, artiste);
      docSolo.saveAndClose();
      compteur++;
    }
  });
  
  SpreadsheetApp.getUi().alert("🚀 Réussi ! Les " + compteur + " fichiers individuels (Solos) ont été créés/mis à jour dans '" + NOM_DOSSIER_RIDERS + "'.\n\nTu peux maintenant lancer l'étape 2 (Fusion Global) si nécessaire.");
}

/**
 * OPTION 2 : Concaténation brute et simple des fichiers solos
 */
function fusionnerRidersEnGlobal() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const dossierDestination = récupérerOuCréerDossierCible(ss.getId(), NOM_DOSSIER_RIDERS);
  
  const fichiers = dossierDestination.getFiles();
  let fichiersSolos = [];
  
  while (fichiers.hasNext()) {
    let fichier = fichiers.next();
    if (fichier.getName().startsWith("Rider - ")) {
      fichiersSolos.push(fichier);
    }
  }
  
  if (fichiersSolos.length === 0) {
    SpreadsheetApp.getUi().alert("⚠️ Aucun fichier individuel ('Rider - ...') n'a été trouvé dans le dossier. Génère d'abord les fichiers solos (Étape 1).");
    return;
  }
  
  // Tri par ordre alphabétique
  fichiersSolos.sort((a, b) => a.getName().localeCompare(b.getName()));
  
  const docGlobal = créerOuNettoyerDocDansDossier("Fichier Global - Tous les Riders", dossierDestination);
  const bodyGlobal = docGlobal.getBody();
  configurerMarges1cm(bodyGlobal);
  
  fichiersSolos.forEach((fichierDrive, index) => {
    // Insère un saut de page avant chaque rider sauf le tout premier
    if (index > 0) {
      bodyGlobal.appendPageBreak();
    }
    
    let idDocSolo = fichierDrive.getId();
    let docSoloSource = DocumentApp.openById(idDocSolo);
    let bodySoloSource = docSoloSource.getBody();
    
    // Concaténation brute de tous les éléments du corps
    for (let i = 0; i < bodySoloSource.getNumChildren(); i++) {
      let element = bodySoloSource.getChild(i).copy();
      let type = element.getType();
      
      if (type === DocumentApp.ElementType.PARAGRAPH) {
        bodyGlobal.appendParagraph(element);
      } else if (type === DocumentApp.ElementType.TABLE) {
        bodyGlobal.appendTable(element);
      } else if (type === DocumentApp.ElementType.LIST_ITEM) {
        bodyGlobal.appendListItem(element);
      }
    }
  });
  
  docGlobal.saveAndClose();
  SpreadsheetApp.getUi().alert("📚 Réussi ! Le fichier Global a été généré en assemblant les " + fichiersSolos.length + " Riders solos.");
}

/**
 * OPTION 3 : Génère uniquement l'onglet courant
 */
function générerRiderArtisteActuel() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetActuelle = ss.getActiveSheet();
  let nomOnglet = sheetActuelle.getName();
  
  if (nomOnglet.startsWith("_")) {
    SpreadsheetApp.getUi().alert("❌ Impossible de générer un rider depuis l'onglet technique '" + nomOnglet + "'.");
    return;
  }
  
  const dossierDestination = récupérerOuCréerDossierCible(ss.getId(), NOM_DOSSIER_RIDERS);
  const artiste = extraireDonnéesFicheArtiste(sheetActuelle);
  
  if (!artiste || !artiste.nom) {
    SpreadsheetApp.getUi().alert("⚠️ Impossible de lire les données de cet artiste.");
    return;
  }
  
  const docSolo = créerOuNettoyerDocDansDossier("Rider - " + artiste.nom, dossierDestination);
  const bodySolo = docSolo.getBody();
  configurerMarges1cm(bodySolo);
  
  construireRiderArtiste(bodySolo, artiste);
  docSolo.saveAndClose();
  
  SpreadsheetApp.getUi().alert("🚀 Réussi ! Le Rider Solo de " + artiste.nom + " a été mis à jour.");
}

/**
 * Extrait précisément toutes les cellules et tableaux d'un onglet artiste
 */
function extraireDonnéesFicheArtiste(sheet) {
  try {
    const artiste = {
      id: sheet.getRange("B4").getValue().toString().trim(),
      nom: sheet.getRange("B3").getValue().toString().trim(),
      langue: sheet.getRange("L9").getValue().toString().trim(), 
      telephone: sheet.getRange("E4").getValue().toString().trim(),
      infosContact: sheet.getRange("E5").getValue().toString().trim(),
      hotel: sheet.getRange("I4").getValue().toString().trim(),
      listeLoges: [], 
      timeline: [],
      produits: { DRINK: [], CATERING: [], HOTEL: [], FOURNITURE: [], REPAS: [] },
      invitations: [],
      commentaires: { Runs: "-", Loges: "-", Autres: "-" }
    };
    
    if (!artiste.nom) return null;

    // --- 1. EXTRACTION TIMELINE ---
    artiste.timeline.push({ type: "Show", deb: formaterHeure(sheet.getRange("E8").getValue()), fin: formaterHeure(sheet.getRange("F8").getValue()) });
    artiste.timeline.push({ type: "Soundcheck", deb: formaterHeure(sheet.getRange("E9").getValue()), fin: formaterHeure(sheet.getRange("F9").getValue()) });
    artiste.timeline.push({ type: "Get-in festival", deb: formaterHeure(sheet.getRange("I10").getValue()), fin: "" });
    artiste.timeline.push({ type: "Installation on stage", deb: formaterHeure(sheet.getRange("I11").getValue()), fin: "" });
    artiste.timeline.push({ type: "Heure arrivée Backstage", deb: formaterHeure(sheet.getRange("I12").getValue()), fin: "" });

    const totalLignesData = sheet.getLastRow() - 13;
    if (totalLignesData <= 0) return artiste;

    // --- 2. EXTRACTION DE LA PLAGE DES PRODUITS (Colonnes A à D) ---
    const rawProduitsData = sheet.getRange(14, 1, totalLignesData, 4).getValues();
    
    rawProduitsData.forEach(row => {
      let categorie = row[0].toString().trim().toUpperCase();
      let produitName = row[1].toString().trim();
      
      if (categorie === "LOGE" || categorie === "LOGES" || produitName.toLowerCase().includes("loge")) {
        if (produitName) artiste.listeLoges.push(produitName);
      }
      
      if (artiste.produits[categorie]) {
        let qte = row[2];
        let com = row[3].toString().trim(); 
        if (produitName || qte) {
          artiste.produits[categorie].push({ nom: produitName || "-", qte: qte || "0", com: com || "-" });
        }
      }
    });

    // --- 3. EXTRACTION DE LA PLAGE DES INVITATIONS DÉDIÉE (Colonnes F à I) ---
    const rawInvitData = sheet.getRange(17, 6, totalLignesData, 4).getValues();
    
    rawInvitData.forEach(row => {
      let typeInvit = row[0].toString().trim();  
      let nom = row[1].toString().trim();        
      let prenom = row[2].toString().trim();     
      let com = row[3].toString().trim();        
      
      if (typeInvit !== "" || nom !== "") {
        artiste.invitations.push({
          type: typeInvit || "-",
          nom: nom || "-",
          prenom: prenom || "-",
          com: com || "-"
        });
      }
    });

    // --- 4. EXTRACTION DES COMMENTAIRES GÉNÉRAUX ---
    artiste.commentaires.Runs = sheet.getRange("L6").getValue().toString().trim() || "-"; 
    artiste.commentaires.Loges = sheet.getRange("L5").getValue().toString().trim() || "-";
    artiste.commentaires.Autres = sheet.getRange("L7").getValue().toString().trim() || "-";

    return artiste;
  } catch (e) {
    Logger.log("Erreur lors de l'extraction de l'onglet " + sheet.getName() + " : " + e.message);
    return null;
  }
}

/**
 * Crée visuellement la mise en page du Rider dans le document Google Doc
 */
function construireRiderArtiste(body, artiste) {
  insérerPhotoOuNomArtiste(body, artiste.id, artiste.nom);

  // Bloc Infos de Contact
  body.appendParagraph("👤 INFOS GENERALES").setHeading(DocumentApp.ParagraphHeading.HEADING2);
  let pContact = body.appendParagraph("");
  
  pContact.appendText("Langue : ").setBold(true).appendText(artiste.langue || "-").setBold(false);
  pContact.appendText("\nTéléphone : ").setBold(true).appendText(artiste.telephone || "-").setBold(false);
  pContact.appendText("\nAutres infos : ").setBold(true).appendText(artiste.infosContact || "-").setBold(false);
  
  let texteLoges = artiste.listeLoges.length > 0 ? artiste.listeLoges.join(", ") : "-";
  pContact.appendText("\nLoges : ").setBold(true).appendText(texteLoges).setBold(false);
  pContact.appendText("\nHôtel : ").setBold(true).appendText(artiste.hotel || "-").setBold(false);

  // Commentaires en texte brut
  pContact.appendText("\n\n💬 COMMENTAIRES :").setBold(true);
  pContact.appendText("\n• Commentaire Runs : ").setBold(true).appendText(artiste.commentaires.Runs).setBold(false);
  pContact.appendText("\n• Commentaire Loges : ").setBold(true).appendText(artiste.commentaires.Loges).setBold(false);
  pContact.appendText("\n• Autres commentaires : ").setBold(true).appendText(artiste.commentaires.Autres).setBold(false);

  // 1. Tableau TIMELINE
  body.appendParagraph("\n⏱️ TIMELINE").setHeading(DocumentApp.ParagraphHeading.HEADING2);
  let tableTime = body.appendTable([["Type", "Début / Start", "Fin / End"]]);
  tableTime.setColumnWidth(0, 220);
  tableTime.setColumnWidth(1, 160);
  tableTime.setColumnWidth(2, 160);

  artiste.timeline.forEach(t => {
    let r = tableTime.appendTableRow();
    r.appendTableCell(t.type);
    r.appendTableCell(t.deb || "-");
    r.appendTableCell(t.fin || "-");
  });

  // 2. Tableaux des PRODUITS par catégorie
  const categoriesA_Afficher = [
    { key: "CATERING", titre: "🍏 CATERING / FOOD" },
    { key: "DRINK", titre: "🍹 DRINKS" },
    { key: "REPAS", titre: "🍽️ REPAS / MEALS" },
    { key: "FOURNITURE", titre: "🛋️ FOURNITURE / FURNITURE" },
    { key: "HOTEL", titre: "🏨 HOTEL" }
  ];

  categoriesA_Afficher.forEach(cat => {
    let listeProds = artiste.produits[cat.key];
    if (listeProds && listeProds.length > 0) {
      body.appendParagraph("\n" + cat.titre).setHeading(DocumentApp.ParagraphHeading.HEADING2);
      let tProd = body.appendTable([["Produit / Product", "Quantité / Quantity", "Commentaire / Comment"]]);
      tProd.setColumnWidth(0, 200);
      tProd.setColumnWidth(1, 80);
      tProd.setColumnWidth(2, 260);

      listeProds.forEach(p => {
        let r = tProd.appendTableRow();
        r.appendTableCell(p.nom);
        r.appendTableCell(p.qte.toString());
        r.appendTableCell(p.com);
      });
    }
  });

  // 3. Tableau des INVITATIONS
  if (artiste.invitations.length > 0) {
    body.appendParagraph("\n🎟️ INVITATIONS / TICKETS").setHeading(DocumentApp.ParagraphHeading.HEADING2);
    let tInvit = body.appendTable([["Type Invitation", "Nom / Last Name", "Prénom / First Name", "Commentaire / Comment"]]);
    tInvit.setColumnWidth(0, 160);
    tInvit.setColumnWidth(1, 120);
    tInvit.setColumnWidth(2, 120);
    tInvit.setColumnWidth(3, 140);

    artiste.invitations.forEach(i => {
      let r = tInvit.appendTableRow();
      r.appendTableCell(i.type);
      r.appendTableCell(i.nom);
      r.appendTableCell(i.prenom);
      r.appendTableCell(i.com);
    });
  }
}

/**
 * LOGIQUE DE SÉCURITÉ PHOTO : Insère l'image 2x plus grande (440px), ou écrit le nom si introuvable.
 */
function insérerPhotoOuNomArtiste(body, artisteId, nomArtiste) {
  let photoTrouvee = false;
  
  if (artisteId) {
    try {
      const dossiers = DriveApp.getFoldersByName(NOM_DOSSIER_IMAGES);
      if (dossiers.hasNext()) {
        const dossierImg = dossiers.next();
        const fichiers = dossierImg.getFilesByName(artisteId + ".jpg");
        
        if (fichiers.hasNext()) {
          const fichierImg = fichiers.next();
          let imageElement = body.appendParagraph("").appendInlineImage(fichierImg.getBlob());
          
          let originalWidth = imageElement.getWidth();
          let originalHeight = imageElement.getHeight();
          
          let newHeight = 440; 
          let newWidth = (originalWidth * newHeight) / originalHeight;
          
          imageElement.setWidth(newWidth).setHeight(newHeight);
          imageElement.getParent().setAlignment(DocumentApp.HorizontalAlignment.CENTER);
          body.appendParagraph(""); 
          photoTrouvee = true;
        }
      }
    } catch (e) {
      Logger.log("Erreur lors de la recherche de photo pour l'ID " + artisteId + " : " + e.message);
    }
  }

  if (!photoTrouvee) {
    let pNomSecours = body.appendParagraph(nomArtiste.toUpperCase());
    pNomSecours.setHeading(DocumentApp.ParagraphHeading.TITLE).setAlignment(DocumentApp.HorizontalAlignment.CENTER);
    body.appendParagraph(""); 
  }
}

/**
 * Utilitaire pour formater l'affichage des heures (Date ou String)
 */
function formaterHeure(cellule) {
  if (!cellule) return "";
  if (cellule instanceof Date) {
    return Utilities.formatDate(cellule, Session.getScriptTimeZone(), "HH:mm");
  }
  return cellule.toString().trim();
}

/**
 * Configure toutes les marges du document à 1 cm (28.34 points)
 */
function configurerMarges1cm(body) {
  const margePoints = 28.3465; 
  body.setMarginTop(margePoints);
  body.setMarginBottom(margePoints);
  body.setMarginLeft(margePoints);
  body.setMarginRight(margePoints);
}

// ==========================================
// OUTILS DRIVE : CRÉATION & NETTOYAGE SÉCURISÉ
// ==========================================

function récupérerOuCréerDossierCible(sheetId, nomDossierCible) {
  const fichierSheet = DriveApp.getFileById(sheetId);
  const dossiersParents = fichierSheet.getParents();
  let dossierParent = dossiersParents.hasNext() ? dossiersParents.next() : DriveApp.getRootFolder();
  
  const sousDossiers = dossierParent.getFoldersByName(nomDossierCible);
  return sousDossiers.hasNext() ? sousDossiers.next() : dossierParent.createFolder(nomDossierCible);
}

function créerOuNettoyerDocDansDossier(nomFichier, dossierCible) {
  const fichiersExistants = dossierCible.getFilesByName(nomFichier);
  if (fichiersExistants.hasNext()) {
    const fichierDrive = fichiersExistants.next();
    const doc = DocumentApp.openById(fichierDrive.getId());
    doc.getBody().clear();
    return doc;
  } else {
    const doc = DocumentApp.create(nomFichier);
    const fichierDrive = DriveApp.getFileById(doc.getId());
    dossierCible.addFile(fichierDrive);
    DriveApp.getRootFolder().removeFile(fichierDrive);
    return doc;
  }
}