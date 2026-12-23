/**
 * SYSTEME GLOBAL EAD - V22
 * Le webhook AppSheet (doPostAppSheet) est supprimé : AppSheet n'est plus utilisé,
 * le seul point d'entrée public est l'API de l'appli (Api_Serveur.gs).
 */

const CONFIG = {
  CELL_ID_ARTISTE: "B4",
  CELL_NOM_ARTISTE: "B3",
  CELL_JOUR: "B9",
  CELL_STAGE: "B6",
  SOURCE_PRODUITS: "A17:D67", 
  SOURCE_INVITS: "F17:I67",   
  SOURCE_RUNS: "K17:T67", 
  SHEET_MENU_REF: "_Menu Déroulants",
  SHEET_INVENTAIRE: "_INVENTAIRE",
  SHEET_RECAP_PROD: "_Recap Produits",
  SHEET_BON_COMMANDE: "_Bon de Commande Produits",
  SHEET_DASHBOARD_RUNS: "_Dashboard Runs"
};


// ==========================================
// SYNCHRO BATCH (DEPUIS LA FEUILLE VERS LES FICHES)
// ==========================================
function syncRecapRunsVersFiches(ss) {
  // Désactivé (synchro 2027, Sync_Serveur.gs) : cette copie par position de ligne réécrivait les fiches.
  // Les runs se modifient dans l'appli ou dans la fiche, et la synchro garde les IDs. Ne pas réactiver.
  console.warn("syncRecapRunsVersFiches désactivé : les fiches ne sont plus réécrites depuis _Recap Runs.");
  return;
  console.log("=== DEBUT DE LA SYNCHRO BATCH RUNS -> FICHES ===");
  const recapSheet = ss.getSheetByName("_Recap Runs");
  if (!recapSheet) {
    console.error("Onglet _Recap Runs introuvable.");
    return;
  }
  
  const lastRow = recapSheet.getLastRow();
  console.log(`Nombre de lignes détectées dans _Recap Runs: ${lastRow}`);
  if (lastRow <= 1) return;

  const allData = recapSheet.getRange(2, 1, lastRow - 1, 24).getValues();
  const byArtist = {};

  allData.forEach((row, index) => {
    const idTech = String(row[21]).trim();          
    const artistName = String(row[0]).trim();       
    const currentLineNumber = index + 2;
    
    if (!idTech || idTech === "" || idTech === "undefined") return;

    if (!/_R\d+$/.test(idTech)) {
      // Log léger pour les lignes Show/Soundcheck de la table globale
      return; 
    }
    
    if (!artistName) {
      console.warn(`Ligne ${currentLineNumber}: ID technique présent (${idTech}) mais colonne Artiste vide.`);
      return;
    }
    
    const match = idTech.match(/_R(\d+)$/);
    if (!match) return;
    
    const runIndex = parseInt(match[1], 10);
    if (isNaN(runIndex)) return;
    
    if (!byArtist[artistName]) byArtist[artistName] = [];
    byArtist[artistName].push({ runIndex, row, currentLineNumber });
  });

  let atLeastOneUpdate = false;

  Object.entries(byArtist).forEach(([artistName, runs]) => {
    const artSheet = ss.getSheetByName(artistName);
    if (!artSheet) {
      console.warn(`Batch : Onglet artiste '${artistName}' inexistant. Ignoré.`);
      return;
    }

    const artRunsRange = artSheet.getRange(CONFIG.SOURCE_RUNS); 
    const artRunsValues = artRunsRange.getValues();             
    let changed = false;

    runs.forEach(({ runIndex, row, currentLineNumber }) => {
      if (runIndex < 0 || runIndex >= artRunsValues.length) {
        console.error(`Batch : runIndex ${runIndex} invalide pour l'artiste ${artistName} (Ligne _Recap Runs: ${currentLineNumber})`);
        return;
      }

      const recapVals = [
        row[4], row[8], row[9], row[11], row[12], row[13], row[3], row[14], row[16], ""
      ];

      const currentVals = artRunsValues[runIndex];
      const isDifferent = recapVals.some((v, i) => String(v).trim() !== String(currentVals[i]).trim());

      if (isDifferent) {
        console.log(`Changement détecté pour ${artistName} (Index Run ${runIndex}, provient de ligne source ${currentLineNumber})`);
        artRunsValues[runIndex] = recapVals;
        changed = true;
      }
    });

    if (changed) {
      artRunsRange.setValues(artRunsValues);
      atLeastOneUpdate = true;
      console.log(`[OK BATCH] Grille mise à jour sur l'onglet : ${artistName}`);
    }
  });

  if (atLeastOneUpdate) {
    reconstruireDashboardRuns2026();
  }
  console.log("=== FIN DE LA SYNCHRO BATCH ===");
}

// ==========================================
// GESTIONNAIRE D'ÉVÉNEMENTS STANDARD
// ==========================================
function onChange(e) {
  if (!e) return;
  const changeType = e.changeType;
  console.log("Evénement onChange détecté, type: " + changeType);
  if (changeType === 'EDIT' || changeType === 'INSERT_ROW' || changeType === 'OTHER') {
    try {
      const ss = SpreadsheetApp.getActiveSpreadsheet();
      syncRecapRunsVersFiches(ss);

      const recapsLegacy = ["_Recap Produits", "_Recap Invitations"];
      recapsLegacy.forEach(sheetName => {
        const sheet = ss.getSheetByName(sheetName);
        if (sheet) {
          const lastRow = sheet.getLastRow();
          if (lastRow > 1) {
            const startScan = Math.max(2, lastRow - 20);
            for (let r = startScan; r <= lastRow; r++) {
              gererModifRecapVersFiche(sheetName, r);
            }
          }
        }
      });
    } catch(err) {
      console.error("Erreur dans onChange AppSheet: " + err.message);
    }
  }
}



// ==========================================
// À AJOUTER dans ton script principal (à côté de syncAllToRecaps)
// ==========================================

/**
 * Détermine quels recaps doivent être resynchronisés en fonction
 * de la cellule éditée (row/col), sans jamais tout relancer en aveugle.
 */
function determinerSyncsNecessaires(row, col) {
  const syncs = { produits: false, runs: false, invits: false, chambres: false, listeArtistes: false };

  // Bloc identité (B3:B9 -> nom, stage, jour) : utilisé par TOUS les recaps
  if (col === 2 && row >= 3 && row <= 9) {
    syncs.produits = syncs.runs = syncs.invits = syncs.chambres = syncs.listeArtistes = true;
    return syncs;
  }

  // Bloc contact (E4:F9), commentaires+langue (L5:L9), get-in (I10:I12) : uniquement Runs
  const impactsRunsUniquement =
    (col >= 5 && col <= 6 && row >= 4 && row <= 9) ||
    (col === 12 && row >= 5 && row <= 9) ||
    (col === 9 && row >= 10 && row <= 12);
  if (impactsRunsUniquement) syncs.runs = true;

  // Bloc chambres/hôtel (H4:I11)
  if (col >= 8 && col <= 9 && row >= 4 && row <= 11) syncs.chambres = true;

  // Tableau principal (lignes 17 à 67)
  if (row >= 17 && row <= 67) {
    if (col >= 1 && col <= 4) syncs.produits = true;  // A:D
    if (col >= 6 && col <= 9) syncs.invits = true;    // F:I
    if (col >= 11 && col <= 20) syncs.runs = true;    // K:T (inclut la colonne Runner)
  }

  return syncs;
}

/**
 * Exécute uniquement les synchros nécessaires, plus les étapes
 * dérivées (hôtel/bon de commande/dashboard) SEULEMENT si leur
 * source respective a changé.
 */
function syncSelectif(artSheet, syncs) {
  const values = artSheet.getRange("B3:B9").getValues();
  const idArt = String(values[1][0]).trim();
  if (!idArt) return;

  const ss = SpreadsheetApp.getActiveSpreadsheet();

  if (syncs.produits) syncRecapProduitsBatch(ss, artSheet, idArt, values);
  if (syncs.runs) syncRecapRunsBatch(ss, artSheet, idArt, values);
  if (syncs.invits) syncInvitationsBatch(ss, artSheet, idArt, values);
  if (syncs.chambres) syncChambresBatch(ss, artSheet, idArt, values);
  if (syncs.listeArtistes) syncListeArtistesBatch(ss, artSheet, idArt, values);

  if (syncs.produits || syncs.runs) {
    SpreadsheetApp.flush();
    if (syncs.produits) {
      syncRecapHotel();       // dépend de _Recap Produits
      syncBonDeCommande();    // dépend de _Recap Produits
    }
    if (syncs.runs) {
      reconstruireDashboardRuns2026(); // dépend de _Recap Runs
    }
  }
}

// ==========================================
// REMPLACE ENTIÈREMENT ton onEdit existant par celui-ci
// ==========================================
function onEdit(e) {
  if (!e) return;

  try {
    const range = e.range;
    const sheet = range.getSheet();
    const name = sheet.getName();
    const row = range.getRow();

    if (name === "_Recap Runs") {
      syncRecapRunsVersFiches(SpreadsheetApp.getActiveSpreadsheet());
      return;
    }
    if (name === "_Recap Produits" || name === "_Recap Invitations") {
      gererModifRecapVersFiche(name, row);
      return;
    }
    if (name === CONFIG.SHEET_INVENTAIRE) {
      if (range.getColumn() === 4 && row > 1 && e.oldValue && e.value) {
        modifierNomProduitDansFiches(String(e.oldValue).trim(), String(e.value).trim());
      }
      return;
    }
    if (name.startsWith("_") || name === "GLOBAL ARTISTES") return;

    if (range.getColumn() === 1 && row >= 17 && row <= 67) {
      updateDropdown(range, e.value);
    }
  } catch (err) {
    console.error("Erreur onEdit (bloc technique): " + err.message);
  }

  // BLOC FICHE ARTISTE : runners + sync sélective des recaps
  const range = e.range;
  const sheet = range.getSheet();
  const sheetName = sheet.getName();
  const col = range.getColumn();
  const row = range.getRow();

  if (sheetName.startsWith("_") || sheetName === "GLOBAL ARTISTES" || sheetName === "AppsScript") {
    return;
  }

  try {
    // Gestion des runners (colonne R = 18, colonnes K:O = 11-15)
    if (col === 18 && row >= 17 && row <= 50) {
      mettreAJourIndisponibiliteRunner(sheet, row);
      configurerMenuDeroulantArtiste(sheet, row);
    } else if (col >= 11 && col <= 15 && row >= 17 && row <= 50) {
      // Ne plus remettre le runner à « TODO » : changer une heure ou un lieu ne doit jamais effacer le runner (synchro 2027).
      mettreAJourIndisponibiliteRunner(sheet, row);
      configurerMenuDeroulantArtiste(sheet, row);
    }

    // Sync sélective : uniquement ce qui est concerné par la cellule éditée
    const syncs = determinerSyncsNecessaires(row, col);
    if (syncs.produits || syncs.runs || syncs.invits || syncs.chambres || syncs.listeArtistes) {
      syncSelectif(sheet, syncs);
    }
  } catch (err) {
    console.error("Erreur onEdit (bloc fiche artiste): " + err.message);
  }
}




function gererModifRecapVersFiche(sheetName, row) {
  // Désactivé (synchro 2027) : les recaps ne réécrivent plus les fiches (voir Sync_Serveur.gs).
  return;
  const configs = {
    "_Recap Produits":    { artCol: 2, idCol: 14, startRow: 17, regex: /_P(\d+)/,   startCol: 1,  numCols: 4 },  
    "_Recap Invitations": { artCol: 2, idCol: 8,  startRow: 17, regex: /_INV_(\d+)/, startCol: 6,  numCols: 4 },  
    "_Recap Runs":        { artCol: 1, idCol: 22, startRow: 17, regex: /_R(\d+)/,   startCol: 11, numCols: 10 } 
  };
  
  if (!configs[sheetName] || row <= 1) return;
  const config = configs[sheetName];
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  
  if (!sheet || row > sheet.getLastRow()) return;
  
  const maxColNeeded = Math.max(sheet.getLastColumn(), config.idCol);
  const rowValues = sheet.getRange(row, 1, 1, maxColNeeded).getValues()[0];
  
  const artistName = String(rowValues[config.artCol - 1]).trim(); 
  const idTechnique = String(rowValues[config.idCol - 1]).trim(); 
  
  if (!artistName || !idTechnique || idTechnique === "" || idTechnique === "undefined") return;
  
  const targetSheet = ss.getSheetByName(artistName);
  if (!targetSheet) return; 

  const match = idTechnique.match(config.regex);
  if (!match || match.length < 2) return; 

  const indexLigneGrille = parseInt(match[1], 10);
  if (isNaN(indexLigneGrille)) return;

  const targetRow = config.startRow + indexLigneGrille;
  if (targetRow < 17 || targetRow > 100) return;

  let gridValues = [];
  if (sheetName === "_Recap Runs") {
    gridValues = [rowValues[4], rowValues[8], rowValues[9], rowValues[11], rowValues[12], rowValues[13], rowValues[3], rowValues[14], rowValues[16], ""];
  } else if (sheetName === "_Recap Produits") {
    gridValues = [rowValues[3], rowValues[6], rowValues[11], rowValues[12]];
  } else if (sheetName === "_Recap Invitations") {
    gridValues = [rowValues[3], rowValues[4], rowValues[5], rowValues[6]];
  }
  
  const currentValues = targetSheet.getRange(targetRow, config.startCol, 1, config.numCols).getValues()[0];
  const stringifiedCurrent = currentValues.map(v => String(v).trim()).join("|");
  const stringifiedGrid = gridValues.map(v => String(v).trim()).join("|");

  if (stringifiedCurrent !== stringifiedGrid) {
    targetSheet.getRange(targetRow, config.startCol, 1, config.numCols).setValues([gridValues]);
    if (sheetName === "_Recap Runs") {
      reconstruireDashboardRuns2026();
    }
  }
}

function syncRecapRunsTrigger() {
  syncRecapRunsVersFiches(SpreadsheetApp.getActiveSpreadsheet());
}

function modifierNomProduitDansFiches(oldName, newName) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheets = ss.getSheets();
  let count = 0;
  
  sheets.forEach(sheet => {
    const sheetName = sheet.getName();
    if (!sheetName.startsWith("_") && sheetName !== "GLOBAL ARTISTES") {
      const range = sheet.getRange(CONFIG.SOURCE_PRODUITS);
      const values = range.getValues();
      let changed = false;
      
      for (let i = 0; i < values.length; i++) {
        if (String(values[i][1]).trim() === oldName) {
          values[i][1] = newName;
          changed = true;
          count++;
        }
      }
      if (changed) range.setValues(values);
    }
  });
  
  if (count > 0) {
    const recapSheet = ss.getSheetByName(CONFIG.SHEET_RECAP_PROD);
    if (recapSheet && recapSheet.getLastRow() > 1) {
      const recapRange = recapSheet.getRange(2, 1, recapSheet.getLastRow() - 1, 14);
      const recapValues = recapRange.getValues();
      let recapChanged = false;
      for (let i = 0; i < recapValues.length; i++) {
        if (String(recapValues[i][6]).trim() === oldName) {
          recapValues[i][6] = newName;
          recapChanged = true;
        }
      }
      if (recapChanged) recapRange.setValues(recapValues);
    }
    SpreadsheetApp.flush(); 
    syncBonDeCommande();
  }
}

function updateDropdown(range, val) {
  const cellProduit = range.offset(0, 1);
  if (!val) {
    cellProduit.clearDataValidations().clearContent();
    return;
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const menuSheet = ss.getSheetByName(CONFIG.SHEET_MENU_REF);
  let colSource;
  const v = val.toString().toUpperCase().trim();
  
  if (v === "HOTEL") colSource = 10;
  else if (v === "LOGE" || v === "LOGES") colSource = 11;
  else if (v === "REPAS") colSource = 12;
  else if (v === "CATERING") colSource = 13;
  else if (v === "DRINK" || v === "DRINKS") colSource = 14;
  else if (v === "MATERIEL" || v === "MATÉRIEL") colSource = 15;
  else if (v === "FOURNITURE" || v === "FOURNITURES") colSource = 17; 

  if (colSource && menuSheet) {
    const lastR = menuSheet.getLastRow();
    const list = menuSheet.getRange(2, colSource, lastR > 1 ? lastR - 1 : 1, 1).getValues().flat().filter(p => p !== "");
    if (list.length > 0) {
      const rule = SpreadsheetApp.newDataValidation().requireValueInList(list, true).build();
      cellProduit.setDataValidation(rule);
    }
  }
}

function syncAllToRecaps(artSheet, bulkCache) {
  const values = artSheet.getRange("B3:B9").getValues();
  const idArt = String(values[1][0]).trim(); 
  if (!idArt) return;

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  
  syncRecapProduitsBatch(ss, artSheet, idArt, values, bulkCache);
  syncRecapRunsBatch(ss, artSheet, idArt, values, bulkCache);
  syncInvitationsBatch(ss, artSheet, idArt, values, bulkCache);
  syncChambresBatch(ss, artSheet, idArt, values, bulkCache);
  syncListeArtistesBatch(ss, artSheet, idArt, values, bulkCache);
  
  if (!bulkCache) {
    SpreadsheetApp.flush(); 
    syncRecapHotel(); 
    syncBonDeCommande();
    reconstruireDashboardRuns2026();
  }
}

function syncRecapProduitsBatch(ss, artSheet, idArt, artValues, bulkCache) {
  const recapSheet = ss.getSheetByName(CONFIG.SHEET_RECAP_PROD);
  if (!recapSheet) return;

  let invMap = {};
  if (bulkCache && bulkCache.inventaireMap) {
    invMap = bulkCache.inventaireMap;
  } else {
    const invSheet = ss.getSheetByName(CONFIG.SHEET_INVENTAIRE);
    if (invSheet) {
      const invData = invSheet.getDataRange().getValues();
      for (let i = 1; i < invData.length; i++) {
        invMap[String(invData[i][3]).trim()] = invData[i];
      }
    }
  }

  const sourceData = artSheet.getRange(CONFIG.SOURCE_PRODUITS).getValues();
  const newRows = [];
  sourceData.forEach((r, i) => {
    const produit = String(r[1]).trim();
    if (produit) {
      const m = invMap[produit] || ["","","","","","",""];
      newRows.push([
        idArt, artValues[0][0], artValues[6][0], m[0]||r[0], m[1], m[2], 
        produit, "", m[4], m[5], m[6], r[2], r[3], idArt + "_P" + i
      ]);
    }
  });

  if (bulkCache) {
    bulkCache.recapProdRows.push(...newRows);
  } else {
    batchWrite(recapSheet, idArt, newRows, 14);
  }
}

function syncBonDeCommande() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const recapProd = ss.getSheetByName(CONFIG.SHEET_RECAP_PROD);
  const bonSheet = ss.getSheetByName(CONFIG.SHEET_BON_COMMANDE);
  if (!recapProd || !bonSheet) return;

  const data = recapProd.getRange("A2:N" + Math.max(2, recapProd.getLastRow())).getValues();
  const aggregation = {};

  data.forEach(row => {
    const idArt = row[0];
    const nomArt = row[1];
    const cat = row[3];
    const designation = row[6];
    if (!designation || !idArt || cat.toString().toUpperCase() === "HOTEL") return;

    // La clé se base uniquement sur l'article (plus de distinction par jour)
    const key = designation; 
    if (!aggregation[key]) {
      aggregation[key] = {
        c: cat, f: row[4], cp: row[5], d: designation, 
        t: row[7], v: row[8], u: row[9], p: row[10], q: 0, arts: []
      };
    }
    aggregation[key].q += Number(row[11]) || 0;
    if (aggregation[key].arts.indexOf(nomArt) === -1) aggregation[key].arts.push(nomArt);
  });

  // Construction des lignes : toutes les colonnes sont décalées d'un cran vers la gauche (13 colonnes au lieu de 14)
  const finalRows = Object.values(aggregation).map((item, i) => [
    item.c, item.f, item.cp, item.d, item.t, item.v, item.u, item.p, item.q, 
    item.arts.join(", "), "", "", "BC_" + i
  ]);

  // Nettoyage et réécriture sur 13 colonnes (A à M)
  if (bonSheet.getLastRow() > 1) bonSheet.getRange(2, 1, bonSheet.getLastRow(), 13).clearContent();
  if (finalRows.length > 0) bonSheet.getRange(2, 1, finalRows.length, 13).setValues(finalRows);
}


function calculerJourPlus(jourBase, nbJours) {
  if (!jourBase) return "";
  const joursSemaine = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
  const jClean = jourBase.toLowerCase().trim();
  let index = joursSemaine.findIndex(j => jClean.includes(j));
  if (index === -1) return jourBase;
  
  index = (index + nbJours) % 7;
  const resultat = joursSemaine[index];
  return resultat.charAt(0).toUpperCase() + resultat.slice(1);
}

function estApresMinuit(heureStr) {
  if (!heureStr) return false;
  const parts = heureStr.split(":");
  if (parts.length >= 1) {
    const h = parseInt(parts[0], 10);
    return (h >= 0 && h < 5); 
  }
  return false;
}

function syncRecapRunsBatch(ss, artSheet, idArt, artValues, bulkCache) {
  const recapSheet = ss.getSheetByName("_Recap Runs");
  if (!recapSheet) return;

  const newRows = [];
  const eData = artSheet.getRange("E4:F9").getDisplayValues();
  const telephoneNum = eData[0][0];   
  const contactGénéral = eData[1][0]; 
  const jourShow = String(artValues[6][0]).trim(); 
  const stageArtiste = String(artValues[3][0]).trim();

  // Extraction de la Langue en L9 (Fiche Artiste)
  const langueArtiste = String(artSheet.getRange("L9").getValue()).trim();

  const generalComments = artSheet.getRange("L5:L7").getDisplayValues();
  const commentLoges  = generalComments[0][0]; 
  const commentRuns   = generalComments[1][0]; 
  const commentAutre  = generalComments[2][0]; 

  const addNonRun = (labelType, heureDebut, heureFin, suffixeID) => {
    if (heureDebut && String(heureDebut).trim() !== "" && String(heureDebut).trim().toLowerCase() !== "x") {
      // On passe à 26 colonnes pour inclure la colonne Z (Langue)
      let r = new Array(26).fill("");
      let jCalculé = estApresMinuit(String(heureDebut).trim()) ? calculerJourPlus(jourShow, 1) : jourShow;
      let jFinCalculé = jCalculé;
      if (heureFin && estApresMinuit(String(heureFin).trim()) && !estApresMinuit(String(heureDebut).trim())) {
        jFinCalculé = calculerJourPlus(jourShow, 1);
      }
      r[0] = artValues[0][0]; r[1] = labelType; r[2] = stageArtiste; r[7] = jCalculé; r[8] = heureDebut;            
      r[10] = (heureFin) ? jFinCalculé : ""; r[11] = (heureFin) ? heureFin : "";    
      r[15] = telephoneNum; r[17] = contactGénéral; 
      r[18] = commentRuns;  r[19] = commentLoges; r[20] = commentAutre; 
      r[21] = idArt + "_" + suffixeID; r[23] = idArt; 
      r[25] = langueArtiste; // Colonne Z (26e colonne)           
      newRows.push(r);
    }
  };

  addNonRun("Show", eData[4][0], eData[4][1], "SHOW");
  addNonRun("Soundcheck", eData[5][0], eData[5][1], "SOUNDCHECK");

  const iFields = artSheet.getRange("I10:I12").getDisplayValues();
  addNonRun("Get-in festival", iFields[0][0], "", "GETIN");
  addNonRun("Installation on stage", iFields[1][0], "", "STAGE_INSTALL");
  addNonRun("Heure arrivée Backstage", iFields[2][0], "", "BACKSTAGE_ARR");

  const data = artSheet.getRange(CONFIG.SOURCE_RUNS).getDisplayValues();
  data.forEach((r, i) => {
    const sens = String(r[0]).trim(); const horPickup = String(r[1]).trim(); const lieuPickup = String(r[2]).trim();      
    const horDrop = String(r[3]).trim(); const lieuDrop = String(r[4]).trim(); const nbPers = String(r[5]).trim();      
    const statutSaisi = String(r[6]).trim(); const runnerName = String(r[7]).trim(); const commentRun = String(r[8]).trim();   

    if (!sens && !horPickup && !lieuPickup) return;

    let typeRunCalculé = "Site"; const sensLower = sens.toLowerCase();
    if (sensLower.startsWith("arriv")) {
      if (lieuPickup.includes("Nantes") && (lieuPickup.includes("Aéro") || lieuPickup.includes("✈️"))) typeRunCalculé = "Avion";
      else if (lieuPickup.includes("Gare") || lieuPickup.includes("🚄")) typeRunCalculé = "Train";
    } else if (sensLower.startsWith("dép") || sensLower.startsWith("dep")) {
      if (lieuDrop.includes("Nantes") && (lieuDrop.includes("Aéro") || lieuDrop.includes("✈️"))) typeRunCalculé = "Avion";
      else if (lieuDrop.includes("Gare") || lieuDrop.includes("🚄")) typeRunCalculé = "Train";
    }

    // --- LOGIQUE DE BASE TEMPORELLE J-1 ---
    // Par défaut, notre base est le jour du show
    let baseJour = jourShow;

    // Si le commentaire contient [J-1], on recule notre jour de base de 1 jour
    if (commentRun.toLowerCase().includes("[j-1]")) {
      baseJour = calculerJourPlus(jourShow, -1);
    }

    let jPick = baseJour; 
    let jDrop = baseJour;
    
    if (sensLower.startsWith("arriv")) {
      // On calcule le drop par rapport à notre base ajustée
      jDrop = estApresMinuit(horDrop) ? calculerJourPlus(baseJour, 1) : baseJour;
    } else if (sensLower.startsWith("dép") || sensLower.startsWith("dep")) {
      // On décale le pick et drop par rapport à notre base ajustée
      jPick = calculerJourPlus(baseJour, 1); 
      jDrop = calculerJourPlus(baseJour, 1);
    }
    // --------------------------------------

    // On passe à 26 colonnes pour inclure la colonne Z (Langue)
    let row = new Array(26).fill("");
    row[0] = artValues[0][0]; row[1] = "Run"; row[2] = stageArtiste; row[3] = statutSaisi; row[4] = sens;                 
    row[5] = typeRunCalculé; row[7] = jPick; row[8] = horPickup; row[9] = lieuPickup; row[10] = jDrop;               
    row[11] = horDrop; row[12] = lieuDrop; row[13] = nbPers; row[14] = runnerName; row[15] = telephoneNum;        
    row[16] = commentRun; row[17] = contactGénéral; 
    row[18] = commentRuns; row[19] = commentLoges; row[20] = commentAutre; 
    row[21] = idArt + "_R" + i; row[23] = idArt; 
    row[25] = langueArtiste; // Colonne Z (26e colonne)             
    newRows.push(row);
  });

  // On indique 26 colonnes pour l'écriture
  if (bulkCache) bulkCache.recapRunsRows.push(...newRows); else batchWrite(recapSheet, idArt, newRows, 26);
}


function syncRecapHotel() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const recapProd = ss.getSheetByName(CONFIG.SHEET_RECAP_PROD);
  const recapHotel = ss.getSheetByName("_Recap Hotel");
  if (!recapProd || !recapHotel) return;
  const data = recapProd.getDataRange().getValues();
  // String(...) : une cellule date ou vide ne doit pas faire planter la synchro de tous les recaps.
  const hotelRows = data.filter(r => r[3] && r[3].toString().toUpperCase() === "HOTEL").map(r => [r[2], r[1], String(r[6]).split('-')[0], r[6], r[1], r[11]]);
  if (recapHotel.getLastRow() > 1) recapHotel.getRange(2, 1, recapHotel.getLastRow(), 6).clearContent();
  if (hotelRows.length > 0) recapHotel.getRange(2, 1, hotelRows.length, 6).setValues(hotelRows);
}

function syncInvitationsBatch(ss, artSheet, idArt, artValues, bulkCache) {
  const recap = ss.getSheetByName("_Recap Invitations"); if (!recap) return;
  const data = artSheet.getRange(CONFIG.SOURCE_INVITS).getValues();
  const rows = data.filter(r => r[0] || r[1]).map((r, i) => [idArt, artValues[0][0], artValues[6][0], r[0], r[1], r[2], r[3], idArt + "_INV_" + i]);
  if (bulkCache) bulkCache.invitRows.push(...rows); else batchWrite(recap, idArt, rows, 8);
}

function syncChambresBatch(ss, artSheet, idArt, artValues, bulkCache) {
  const recap = ss.getSheetByName("_Recap Chambres"); if (!recap) return;
  const hData = artSheet.getRange("H4:I11").getValues();
  const hotelNom = hData[0][1]; const data = hData.slice(3);
  const rows = data.filter(r => r[0] && r[1] > 0).map((r, i) => [idArt, artValues[0][0], artValues[6][0], hotelNom, r[0], r[1], idArt + "_CH_" + i]);
  if (bulkCache) bulkCache.chambreRows.push(...rows); else batchWrite(recap, idArt, rows, 7);
}

function syncListeArtistesBatch(ss, artSheet, idArt, artValues, bulkCache) {
  const r = ss.getSheetByName("_Liste_Artistes"); if (!r) return;
  const stage = artValues[3][0].toString(); const jour = artValues[6][0].toString();
  const labelMenu = "[" + jour.substring(0,3) + " - " + stage.split(" ")[0] + "] " + artValues[0][0];
  const rowData = [[idArt, artValues[0][0], jour, stage, labelMenu, "Liste_Artistes_Images/" + idArt + ".jpg"]];
  if (bulkCache) bulkCache.listeArtistesRows.push(...rowData); else batchWrite(r, idArt, rowData, 6);
}

function batchWrite(sheet, idArt, newRows, numCols) {
  const idStr = String(idArt).trim(); let data = [];
  if (sheet.getLastRow() > 0) data = sheet.getDataRange().getValues();
  
  const filteredData = data.filter((row, index) => {
    if (index === 0) return true; 
    const matchCol0 = String(row[0]).trim() === idStr;
    const matchCol23 = (row.length > 23) ? String(row[23]).trim() === idStr : false;
    return !matchCol0 && !matchCol23;
  });
  
  sheet.clearContents();
  if (filteredData.length > 0) sheet.getRange(1, 1, filteredData.length, filteredData[0].length).setValues(filteredData);
  if (newRows.length > 0) sheet.getRange(sheet.getLastRow() + 1, 1, newRows.length, numCols).setValues(newRows);
}

function RECONSTRUIRE_TOUT() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const bulkCache = { recapProdRows: [], recapRunsRows: [], invitRows: [], chambreRows: [], listeArtistesRows: [], inventaireMap: {} };
  const invSheet = ss.getSheetByName(CONFIG.SHEET_INVENTAIRE);
  if (invSheet) {
    const invData = invSheet.getDataRange().getValues();
    for (let i = 1; i < invData.length; i++) bulkCache.inventaireMap[String(invData[i][3]).trim()] = invData[i];
  }

  ss.getSheets().forEach(s => {
    const sheetName = s.getName();
    if (!sheetName.startsWith("_") && sheetName !== "GLOBAL ARTISTES" && sheetName !== "AppsScript") {
      const values = s.getRange("B3:B9").getValues(); if (String(values[1][0]).trim()) syncAllToRecaps(s, bulkCache);
    }
  });

  const clearAndWriteBulk = (sheetName, rows, numCols) => {
    const sheet = ss.getSheetByName(sheetName); if (!sheet) return;
    const lastRow = sheet.getLastRow(); if (lastRow > 1) sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).clearContent();
    if (rows.length > 0) sheet.getRange(2, 1, rows.length, numCols).setValues(rows);
  };

  clearAndWriteBulk(CONFIG.SHEET_RECAP_PROD, bulkCache.recapProdRows, 14);
  clearAndWriteBulk("_Recap Runs", bulkCache.recapRunsRows, 26); 
  clearAndWriteBulk("_Recap Invitations", bulkCache.invitRows, 8);
  clearAndWriteBulk("_Recap Chambres", bulkCache.chambreRows, 7);
  clearAndWriteBulk("_Liste_Artistes", bulkCache.listeArtistesRows, 6);

  SpreadsheetApp.flush(); syncRecapHotel(); syncBonDeCommande(); reconstruireDashboardRuns2026();
}
