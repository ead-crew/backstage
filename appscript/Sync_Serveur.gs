/**
 * SYNCHRO SHEETS <-> FIRESTORE (lot 1, 2027) : partie Apps Script. Règles pures dans Sync_Logique.gs.
 * - Fiche -> Firestore : une modification de cellule est seulement notée dans une file d'attente (syncMarquerModification_,
 *   appelé par dispOnEdit : instantané, sans verrou). L'envoi est fait en lot par un seul traitement à la fois
 *   (syncTraiterFile_), quelques secondes après la dernière modification, ou par le déclencheur d'une minute.
 * - Firestore -> fiche : syncPasseriodique (une minute pour la file, 5 min pour l'appli -> fiche) et syncRunApi_
 *   (immédiat, après un statut du runner).
 *   Un document est marqué « aSynchroniserSheet = true » par l'appli quand il doit être écrit dans la fiche.
 * - Firestore est lu et écrit avec le compte de service (comme Import_Firestore.gs) : les règles ne s'appliquent pas.
 *   Chaque écriture porte une précondition (updateTime) : si l'appli a écrit entre-temps, on relit et on recommence.
 * - Pas de doGet. Les fonctions appelées par l'API se terminent par « _ ».
 */

const SYNC_SRV = {
  ESSAIS: 3,
  COULEUR_ERREUR: "#f4cccc",
  PREFIXE: "Synchro : ",
  COL_ID_PRODUIT: 10, // J : identifiant stable d'une ligne de produit (colonne masquée)
  COL_RUN: { sens: 11, pu: 12, lieuPu: 13, do: 14, lieuDo: 15, pax: 16, runner: 18, commentaire: 19, jour: 24 },
  COL_PRODUIT: { cat: 1, produit: 2, qte: 3, com: 4, fait: 5 },
  MSG_CONFLIT: "Modifié aussi dans l'appli : la valeur de l'appli est gardée.",
  ATTENTE_MS: 3000,          // après une modification : on attend un peu, une rafale de modifications ne lance qu'un envoi
  TENTATIVES_MAX: 8,         // un élément de la file qui échoue 8 fois est abandonné (et noté dans _Journal)
  TOURS_MAX: 5,              // nombre de relectures de la file par traitement
  DUREE_MAX_MS: 240000,      // un traitement s'arrête après 4 min (limite Apps Script : 6 min), le suivant reprend
  PROP_PASSAGE: "SYNC_DERNIER_PASSAGE" // dernier passage « Firestore -> fiches »
};

// apres : fiches dont les récapitulatifs hérités doivent être recalculés (une fois par traitement, pas par run).
const SYNC_CACHE = { sa: null, jeton: null, apres: {} };

// ==========================================
// FIRESTORE (REST, compte de service)
// ==========================================

function syncAcces_() {
  if (!SYNC_CACHE.sa) SYNC_CACHE.sa = importCompteService_();
  if (!SYNC_CACHE.jeton) SYNC_CACHE.jeton = importJetonAcces_(SYNC_CACHE.sa);
  return SYNC_CACHE;
}

function syncBaseUrl_() {
  return "https://firestore.googleapis.com/v1/projects/" + syncAcces_().sa.project_id + "/databases/(default)/documents";
}

function syncHttp_(url, methode, corps) {
  const options = {
    method: methode,
    headers: { Authorization: "Bearer " + syncAcces_().jeton },
    muteHttpExceptions: true
  };
  if (corps) {
    options.contentType = "application/json";
    options.payload = JSON.stringify(corps);
  }
  const rep = UrlFetchApp.fetch(url, options);
  return { code: rep.getResponseCode(), texte: rep.getContentText() };
}

// Lit un document (chemin « runs/ID »). Renvoie null s'il n'existe pas.
function syncLireDoc_(chemin) {
  const r = syncHttp_(syncBaseUrl_() + "/" + chemin, "get");
  if (r.code === 404) return null;
  if (r.code !== 200) throw new Error("Lecture Firestore « " + chemin + " » refusée (code " + r.code + ").");
  const d = JSON.parse(r.texte);
  return { champs: syncDecodeChamps_(d.fields), majLe: d.updateTime };
}

// Écrit un lot de documents. Renvoie false si une précondition n'est plus vraie (document changé entre-temps).
// ecritures : { chemin, champs } (mise à jour partielle : seuls ces champs changent) ou { chemin, supprimer: true },
// avec precondition optionnelle : { updateTime } ou { exists: false }.
function syncEcrireLot_(ecritures) {
  const pid = syncAcces_().sa.project_id;
  const nom = chemin => "projects/" + pid + "/databases/(default)/documents/" + chemin;
  const writes = ecritures.map(e => {
    const w = {};
    if (e.supprimer) {
      w.delete = nom(e.chemin);
    } else {
      w.update = { name: nom(e.chemin), fields: fsChamps_(e.champs) };
      w.updateMask = { fieldPaths: Object.keys(e.champs) };
    }
    if (e.precondition) w.currentDocument = e.precondition;
    return w;
  });
  const r = syncHttp_(syncBaseUrl_() + ":commit", "post", { writes: writes });
  if (r.code === 200) return true;
  if (r.code === 404 || r.code === 409 || (r.code === 400 && /FAILED_PRECONDITION|ALREADY_EXISTS/.test(r.texte))) return false;
  throw new Error("Écriture Firestore refusée (code " + r.code + ") : " + r.texte.slice(0, 300));
}

// Lit le document, calcule la nouvelle version, l'écrit si personne ne l'a changé entre-temps (sinon relit et recommence).
// calcul(actuel) renvoie { champs, final, supprimer } ; actuel est null si le document n'existe pas.
function syncEssayer_(chemin, calcul) {
  for (let essai = 1; essai <= SYNC_SRV.ESSAIS; essai++) {
    const lu = syncLireDoc_(chemin);
    const calc = calcul(lu ? lu.champs : null);
    if (calc.rien) return calc; // rien n'a changé : aucune écriture
    if (calc.supprimer) {
      if (!lu) return calc;
      if (syncEcrireLot_([{ chemin: chemin, supprimer: true, precondition: { updateTime: lu.majLe } }])) return calc;
    } else if (syncEcrireLot_([{ chemin: chemin, champs: calc.champs, precondition: lu ? { updateTime: lu.majLe } : { exists: false } }])) {
      return calc;
    }
  }
  throw new Error("« " + chemin + " » modifié en même temps dans l'appli : synchro à relancer.");
}

// Garde une copie d'un document supprimé dans la collection archives (récupérable).
function syncArchiver_(chemin, champs) {
  syncEcrireLot_([{
    chemin: "archives/" + Utilities.getUuid(),
    champs: { source: chemin, archiveLe: new Date(), donnees: champs },
    precondition: { exists: false }
  }]);
}

// Documents dont l'appli demande la synchro vers la fiche (aSynchroniserSheet == true). Renvoie les identifiants.
function syncEnAttenteFirestore_(collection) {
  const r = syncHttp_(syncBaseUrl_() + ":runQuery", "post", {
    structuredQuery: {
      from: [{ collectionId: collection }],
      where: { fieldFilter: { field: { fieldPath: "aSynchroniserSheet" }, op: "EQUAL", value: { booleanValue: true } } },
      limit: 200
    }
  });
  if (r.code !== 200) throw new Error("Lecture des documents à synchroniser (" + collection + ") : code " + r.code);
  return JSON.parse(r.texte)
    .filter(x => x.document)
    .map(x => x.document.name.split("/").pop());
}

// Tous les documents d'une collection : [{ id, champs }] (jusqu'à 1000).
function syncListerDocs_(collection) {
  const r = syncHttp_(syncBaseUrl_() + ":runQuery", "post", {
    structuredQuery: { from: [{ collectionId: collection }], limit: 1000 }
  });
  if (r.code !== 200) throw new Error("Lecture de la collection « " + collection + " » : code " + r.code);
  return JSON.parse(r.texte)
    .filter(x => x.document)
    .map(x => ({ id: x.document.name.split("/").pop(), champs: syncDecodeChamps_(x.document.fields) }));
}

// Runs supprimés dans les fiches indiquées (ligne effacée en entier) : renvoie leurs identifiants.
// Une seule lecture de la collection runs, quel que soit le nombre de fiches.
function syncRunsDisparusFiches_(ss, noms) {
  const F = DISP_CFG.FICHE;
  const nb = F.DERNIERE_LIGNE - F.PREMIERE_LIGNE + 1;
  const docs = syncListerDocs_("runs");
  const trouves = [];
  noms.forEach(nom => {
    const sheet = ss.getSheetByName(nom);
    if (!sheet) return;
    const cles = [];
    sheet.getRange(F.PREMIERE_LIGNE, F.SENS, nb, DISP_NB_COLS_LIGNE).getDisplayValues().forEach(v => {
      [v[F.ID - F.SENS], v[F.GROUPE - F.SENS]].forEach(x => {
        const t = String(x).trim();
        if (t) { cles.push(t); cles.push(importIdDoc_(t)); }
      });
    });
    syncRunsDisparus_(nom, docs, cles)
      .forEach(id => { if (trouves.indexOf(id) === -1) trouves.push(id); });
  });
  return trouves;
}

// ==========================================
// SIGNALEMENTS DANS LA FICHE (cellule rouge + note)
// ==========================================

function syncSignaler_(sheet, row, colDebut, nbCols, message) {
  const plage = sheet.getRange(row, colDebut, 1, nbCols);
  plage.setBackground(SYNC_SRV.COULEUR_ERREUR);
  sheet.getRange(row, colDebut).setNote(SYNC_SRV.PREFIXE + message);
}

// Retire les signalements de synchro d'une plage de la ligne : note de synchro et fond rouge (remis en blanc).
function syncEffacerSignaux_(sheet, row, colDebut, nbCols) {
  const plage = sheet.getRange(row, colDebut, 1, nbCols);
  const notes = plage.getNotes()[0];
  const fonds = plage.getBackgrounds()[0];
  notes.forEach((note, i) => {
    const cellule = sheet.getRange(row, colDebut + i);
    if (String(note).indexOf(SYNC_SRV.PREFIXE) === 0) cellule.setNote("");
    if (String(fonds[i]).toLowerCase() === SYNC_SRV.COULEUR_ERREUR) cellule.setBackground("#ffffff");
  });
}

// Même chose pour un bloc de lignes : deux lectures au lieu de deux par ligne, et seules les cellules signalées sont modifiées.
function syncEffacerSignauxBloc_(sheet, ligne1, nbLignes, colDebut, nbCols) {
  const plage = sheet.getRange(ligne1, colDebut, nbLignes, nbCols);
  const notes = plage.getNotes();
  const fonds = plage.getBackgrounds();
  const avecNote = [], rouges = [];
  for (let i = 0; i < nbLignes; i++) {
    for (let j = 0; j < nbCols; j++) {
      const note = String(notes[i][j]).indexOf(SYNC_SRV.PREFIXE) === 0;
      const rouge = String(fonds[i][j]).toLowerCase() === SYNC_SRV.COULEUR_ERREUR;
      if (!note && !rouge) continue;
      const a1 = sheet.getRange(ligne1 + i, colDebut + j).getA1Notation();
      if (note) avecNote.push(a1);
      if (rouge) rouges.push(a1);
    }
  }
  if (avecNote.length) sheet.getRangeList(avecNote).clearNote();
  if (rouges.length) sheet.getRangeList(rouges).setBackground("#ffffff");
}

// Recalcule les récapitulatifs hérités des fiches modifiées, une seule fois par traitement.
function syncFinirEcritures_(ss) {
  const noms = Object.keys(SYNC_CACHE.apres);
  SYNC_CACHE.apres = {};
  if (noms.length) dispApresEcriture_(ss, noms);
}

// ==========================================
// RUNS (bloc K:X de chaque fiche)
// ==========================================

function syncIdArtisteFiche_(sheet) {
  return String(sheet.getRange(DISP_CFG.CELL_ID_ARTISTE).getDisplayValue()).trim();
}

function syncJourShow_(sheet) {
  return String(sheet.getRange(DISP_CFG.CELL_JOUR_SHOW).getDisplayValue()).trim();
}

// Lignes d'un run dans une fiche : ID (V) ou groupe (W) égal à la clé du run (groupe pour un run partagé).
function syncLignesDuRun_(sheet, cle) {
  const F = DISP_CFG.FICHE;
  const nb = F.DERNIERE_LIGNE - F.PREMIERE_LIGNE + 1;
  const bloc = sheet.getRange(F.PREMIERE_LIGNE, F.SENS, nb, DISP_NB_COLS_LIGNE).getDisplayValues();
  const lignes = [];
  bloc.forEach((v, i) => {
    const id = String(v[F.ID - F.SENS]).trim();
    const groupe = String(v[F.GROUPE - F.SENS]).trim();
    if (id === cle || groupe === cle) lignes.push(F.PREMIERE_LIGNE + i);
  });
  return lignes;
}

// Ligne de run vidée comme une ligne libre : statut et runner remis à leurs valeurs par défaut, ID et groupe effacés.
function syncVideLigneRun_(sheet, row) {
  const F = DISP_CFG.FICHE;
  sheet.getRange(row, F.SENS, 1, F.COMMENTAIRE - F.SENS + 1).setValues([[
    "", "", "", "", "", "", DISP_CFG.STATUTS[0], DISP_CFG.RUNNER_A_ATTRIBUER, ""
  ]]);
  sheet.getRange(row, F.ID, 1, F.JOUR_FORCE - F.ID + 1).clearContent();
}

// Retire le run des fiches qui ne sont plus ses artistes (garder = fiches qui le restent).
function syncRetirerRun_(ss, cle, garder) {
  dispOngletsArtistes_(ss).forEach(sheet => {
    if (garder.indexOf(sheet.getName()) !== -1) return;
    syncLignesDuRun_(sheet, cle).forEach(row => syncVideLigneRun_(sheet, row));
  });
}

// Écrit un run dans sa ligne de la fiche, ou dans une ligne libre s'il n'y en a pas. d : document Firestore du run.
function syncEcrireRunFiche_(ss, nomFiche, d) {
  const F = DISP_CFG.FICHE;
  const sheet = ss.getSheetByName(nomFiche);
  if (!sheet) return null;
  const partage = !!d.groupe;
  let row = syncLignesDuRun_(sheet, d.id)[0];
  if (!row) {
    const nb = F.DERNIERE_LIGNE - F.PREMIERE_LIGNE + 1;
    const bloc = sheet.getRange(F.PREMIERE_LIGNE, F.SENS, nb, DISP_NB_COLS_LIGNE).getDisplayValues();
    const libre = bloc.findIndex(dispLigneLibre_);
    if (libre === -1) throw new Error("Plus de ligne libre dans « " + nomFiche + " » (lignes 17 à 67).");
    row = F.PREMIERE_LIGNE + libre;
    const ids = bloc.map(v => String(v[F.ID - F.SENS]).trim());
    // Run partagé : une ligne par artiste avec son propre ID ; run seul : l'ID du run.
    sheet.getRange(row, F.ID).setValue(partage ? dispNouvelId_(syncIdArtisteFiche_(sheet), ids) : d.id);
    sheet.getRange(row, F.GROUPE).setValue(partage ? d.groupe : "");
  }
  const jourForce = dispJourForce_({ jour: d.jour, sens: d.sens, pu: d.pu, commentaire: d.commentaire }, syncJourShow_(sheet), partage);
  dispEcrireLigne_({ sheet: sheet, row: row }, {
    sens: d.sens, pu: d.pu, lieuPu: d.lieuPu, do: d.do, lieuDo: d.lieuDo, pax: d.pax,
    statut: d.statut || DISP_CFG.STATUTS[0], runner: d.runner || DISP_CFG.RUNNER_A_ATTRIBUER, commentaire: d.commentaire
  }, jourForce);
  return row;
}

// Réécrit un run dans toutes ses fiches d'après le document final, vide les fiches qui ne sont plus concernées,
// puis signale les champs en conflit (l'appli a gardé sa valeur).
function syncReecrireRun_(ss, cle, fin, membres, conflits) {
  const F = DISP_CFG.FICHE;
  membres.forEach(nom => {
    const sheet = ss.getSheetByName(nom);
    if (sheet) syncLignesDuRun_(sheet, cle).forEach(row => syncEffacerSignaux_(sheet, row, F.SENS, DISP_NB_COLS_LIGNE));
  });
  membres.forEach(nom => syncEcrireRunFiche_(ss, nom, fin));
  syncRetirerRun_(ss, cle, membres);
  conflits.forEach(f => membres.forEach(nom => {
    const sheet = ss.getSheetByName(nom);
    if (sheet) syncLignesDuRun_(sheet, cle).forEach(row => syncSignaler_(sheet, row, SYNC_SRV.COL_RUN[f], 1, SYNC_SRV.MSG_CONFLIT));
  }));
  membres.forEach(nom => (SYNC_CACHE.apres[nom] = true)); // récapitulatifs recalculés une fois en fin de traitement
}

// Run invalide : ses lignes sont signalées, rien n'est envoyé dans Firestore.
function syncSignalerRun_(ss, cle, artistes, message) {
  const F = DISP_CFG.FICHE;
  artistes.forEach(a => {
    const sheet = ss.getSheetByName(a.sheet);
    if (!sheet) return;
    syncLignesDuRun_(sheet, cle).forEach(row => {
      syncEffacerSignaux_(sheet, row, F.SENS, F.COMMENTAIRE - F.SENS + 1);
      syncSignaler_(sheet, row, F.SENS, F.COMMENTAIRE - F.SENS + 1, message);
    });
  });
}

// Date de pick-up d'un run (jour du festival + heure), comme dispAnalyser_.
function syncDateRun_(jour, pu) {
  const iso = DISP_CFG.JOURS_FESTIVAL[jour];
  const minutes = dispParseHeure_(pu);
  if (!iso || minutes === null) return null;
  return dispCombiner_(new Date(iso + "T00:00:00"), minutes);
}

// Donne un ID aux runs saisis sans ID dans les lignes indiquées (liste de numéros de ligne) et renvoie les clés
// (groupe ou ID) de ces lignes. Une seule lecture du bloc, quel que soit le nombre de lignes.
function syncAssurerIdsRuns_(sheet, lignes) {
  const F = DISP_CFG.FICHE;
  const nb = F.DERNIERE_LIGNE - F.PREMIERE_LIGNE + 1;
  const bloc = sheet.getRange(F.PREMIERE_LIGNE, F.SENS, nb, DISP_NB_COLS_LIGNE).getDisplayValues();
  const idArtiste = syncIdArtisteFiche_(sheet);
  const ids = bloc.map(v => String(v[F.ID - F.SENS]).trim());
  const cles = [];
  for (const row of lignes) {
    if (row < F.PREMIERE_LIGNE || row > F.DERNIERE_LIGNE) continue;
    const i = row - F.PREMIERE_LIGNE;
    const v = bloc[i];
    const remplie = [F.SENS, F.PU, F.LIEU_PU, F.DO, F.LIEU_DO].some(c => String(v[c - F.SENS]).trim() !== "");
    if (remplie && !ids[i] && idArtiste) {
      ids[i] = dispNouvelId_(idArtiste, ids);
      sheet.getRange(row, F.ID).setValue(ids[i]);
    }
    const cle = String(v[F.GROUPE - F.SENS]).trim() || ids[i];
    if (cle && cles.indexOf(cle) === -1) cles.push(cle);
  }
  return cles;
}

// Fiche -> Firestore, pour des runs : lit toutes les fiches (même logique que l'appli), valide, arbitre, écrit.
function syncRunsSurEdition_(ss, cles) {
  const lu = dispLireFiches_(ss);
  const refs = dispChargerReferentiels_(ss);
  const runs = dispAnalyser_(dispRegrouper_(lu.lignes), refs);
  const idParFiche = {};
  lu.artistes.forEach(a => (idParFiche[a.sheet] = a.idArtiste));
  // Un run en échec ne bloque pas les autres : on les traite tous, puis on signale la première erreur.
  const erreurs = [];
  cles.forEach(cle => {
    try {
      syncRunSurEdition_(ss, cle, runs.find(r => r.key === cle) || null, refs, idParFiche);
    } catch (err) {
      console.error("Synchro run « " + cle + " » : " + err.message);
      erreurs.push(err);
    }
  });
  syncFinirEcritures_(ss);
  if (erreurs.length) throw erreurs[0];
}

function syncRunSurEdition_(ss, cle, truth, refs, idParFiche) {
  const id = importIdDoc_(cle);
  const chemin = "runs/" + encodeURIComponent(id);

  if (!truth) {
    // Plus aucune ligne de ce run dans les fiches : supprimé dans la fiche, sauf si l'appli l'a créé et ne l'a pas encore écrit.
    const lu = syncLireDoc_(chemin);
    if (lu && lu.champs.aSynchroniserSheet === true) { syncPousserRun_(ss, id); return; }
    syncRetirerRun_(ss, cle, []);
    if (lu) {
      syncArchiver_(chemin, lu.champs);
      syncEcrireLot_([{ chemin: chemin, supprimer: true, precondition: { updateTime: lu.majLe } }]);
    }
    return;
  }

  const valides = dispValiderChamps_({
    sens: truth.sens, pu: truth.pu, lieuPu: truth.lieuPu, do: truth.do, lieuDo: truth.lieuDo,
    pax: truth.paxTexte, runner: truth.runner, commentaire: truth.commentaire, jour: truth.jourForce
  }, refs);
  if (valides.erreur) { syncSignalerRun_(ss, cle, truth.artistes, valides.erreur); return; }
  const saisi = syncChampsRun_(valides, truth.jour);

  let conflits = [];
  const calcul = actuel => {
    const fin = syncDocRun_(truth, idParFiche);
    let rien = false;
    if (actuel) {
      const arb = syncArbitrer_(actuel, saisi, SYNC_CFG.RUN_CHAMPS, actuel.champsMaj, actuel.sheetSyncMs);
      conflits = arb.conflits;
      rien = syncRunInchange_(actuel, arb, truth.statut, fin.artistes);
      SYNC_CFG.RUN_CHAMPS.forEach(f => { fin[f] = conflits.indexOf(f) !== -1 ? actuel[f] : saisi[f]; });
      fin.statut = actuel.statut || fin.statut; // le statut appartient à l'appli
    } else {
      conflits = [];
      SYNC_CFG.RUN_CHAMPS.forEach(f => { fin[f] = saisi[f]; });
    }
    fin.date = syncDateRun_(fin.jour, fin.pu);
    const champs = Object.assign({}, fin, { sheetSyncMs: new Date(), aSynchroniserSheet: false });
    if (actuel) delete champs.statut;
    return { champs: champs, final: fin, supprimer: false, rien: rien };
  };

  const res = syncEssayer_(chemin, calcul);
  const membres = res.final.artistes.map(a => a.sheet).filter(Boolean);
  if (res.rien) {
    // La fiche et l'appli sont identiques : on n'écrit rien (ni dans Firestore, ni dans la fiche, où l'on risquerait
    // de réécrire une cellule en cours de saisie). On retire seulement un ancien signalement d'erreur.
    const F = DISP_CFG.FICHE;
    membres.forEach(nom => {
      const sheet = ss.getSheetByName(nom);
      if (sheet) syncLignesDuRun_(sheet, cle).forEach(row => syncEffacerSignaux_(sheet, row, F.SENS, DISP_NB_COLS_LIGNE));
    });
    return;
  }
  syncReecrireRun_(ss, cle, res.final, membres, conflits);
}

// Firestore -> fiche, pour un run : écrit le document dans ses fiches puis retire le marqueur (si rien n'a changé entre-temps).
function syncPousserRun_(ss, id) {
  const chemin = "runs/" + encodeURIComponent(id);
  const lu = syncLireDoc_(chemin);
  if (!lu || lu.champs.aSynchroniserSheet !== true) return false;
  const d = Object.assign({}, lu.champs, { id: id });
  syncReecrireRun_(ss, id, d, (d.artistes || []).map(a => a.sheet).filter(Boolean), []);
  syncFinirEcritures_(ss);
  return syncEcrireLot_([{
    chemin: chemin,
    champs: { aSynchroniserSheet: false, sheetSyncMs: new Date() },
    precondition: { updateTime: lu.majLe }
  }]);
}

// ==========================================
// PRODUITS DU RIDER (colonnes A:E de chaque fiche, identifiant en J)
// ==========================================

// Lignes produits d'une fiche (A:J) : identifiant stable en J, état « vide » si A:E sont vides.
function syncLireProduits_(sheet) {
  const F = DISP_CFG.FICHE, R = DISP_CFG.RIDER, C = SYNC_SRV.COL_ID_PRODUIT;
  const nb = F.DERNIERE_LIGNE - F.PREMIERE_LIGNE + 1;
  const bloc = sheet.getRange(F.PREMIERE_LIGNE, R.CAT, nb, C - R.CAT + 1).getDisplayValues();
  return bloc.map((v, i) => ({
    row: F.PREMIERE_LIGNE + i,
    id: String(v[C - 1]).trim(),
    cat: String(v[R.CAT - 1]).trim(),
    produit: String(v[R.PRODUIT - 1]).trim(),
    qte: String(v[R.QTE - 1]).trim(),
    com: String(v[R.COM - 1]).trim(),
    fait: logEstCoche_(v[R.FAIT - 1]),
    // Ligne vide : catégorie, produit, quantité et commentaire vides. La colonne E (cases « Prêt ») est ignorée :
    // une case décochée s'affiche « FALSE », ce qui ferait passer toute ligne vide pour un produit.
    vide: v.slice(R.CAT - 1, R.COM).every(x => String(x).trim() === "")
  }));
}

// Valide les lignes d'une fiche (logValiderProduit_). Une ligne invalide est signalée et ne bouge pas (ignores).
function syncAnalyserProduits_(lignes, idArtiste, existants) {
  // nouveaux : lignes saisies sans identifiant qui viennent d'en recevoir un (à écrire en J, voir syncSurRiders_).
  const res = { saisis: [], ignores: [], erreurs: [], nouveaux: [] };
  const tous = existants.slice();
  lignes.forEach(l => {
    if (l.vide) return;
    const c = logValiderProduit_({ cat: l.cat, produit: l.produit, qte: l.qte, com: l.com });
    if (c.erreur) {
      res.erreurs.push({ row: l.row, message: c.erreur });
      if (l.id) res.ignores.push(l.id);
      return;
    }
    let id = l.id;
    if (!id) { id = syncNouvelIdProduit_(idArtiste, tous); tous.push(id); res.nouveaux.push({ row: l.row, id: id }); }
    res.saisis.push({ id: id, cat: c.cat, produit: c.produit, qte: c.qte, com: c.com, fait: l.fait });
  });
  return res;
}

// Réécrit le bloc produits d'une fiche d'après la liste finale. Les lignes sont repérées par identifiant ;
// les produits retirés sont vidés ; les lignes invalides (ignores) ne bougent pas.
function syncEcrireProduits_(sheet, produits, ignores) {
  const R = DISP_CFG.RIDER, C = SYNC_SRV.COL_ID_PRODUIT;
  const garder = {};
  produits.forEach(p => (garder[p.id] = true));
  // Identifiant sans produit : si la ligne est déjà vide, on retire seulement l'identifiant (un seul appel, sans
  // toucher aux listes déroulantes) ; sinon on vide la ligne comme avant.
  const orphelins = [];
  let modifs = 0; // nombre de lignes dont le contenu visible a changé
  syncLireProduits_(sheet).forEach(l => {
    if (!l.id || garder[l.id] || ignores.indexOf(l.id) !== -1) return;
    if (l.vide) orphelins.push(sheet.getRange(l.row, C).getA1Notation());
    else { syncVideProduit_(sheet, l.row); modifs++; }
  });
  if (orphelins.length) sheet.getRangeList(orphelins).clearContent();
  const relues = syncLireProduits_(sheet);
  const ligneDe = {};
  relues.forEach(l => { if (l.id) ligneDe[l.id] = l; });
  produits.forEach(p => {
    if (ignores.indexOf(p.id) !== -1) return;
    let l = ligneDe[p.id];
    if (!l) {
      l = relues.find(x => x.vide && !x.id);
      if (!l) throw new Error("Plus de ligne libre pour les produits de « " + sheet.getName() + " » (lignes 17 à 67).");
      l.id = p.id;
      l.vide = false;
      ligneDe[p.id] = l;
      sheet.getRange(l.row, C).setValue(p.id);
    }
    // Ligne déjà identique : on n'y touche pas (pas d'écriture inutile, pas de cellule réécrite pendant une saisie).
    const memes = l.cat === p.cat && l.produit === p.produit && syncQteEgale_(l.qte, p.qte) && l.com === p.com &&
      l.fait === (p.fait === true);
    if (memes) return;
    const catAvant = l.cat;
    sheet.getRange(l.row, R.CAT, 1, R.FAIT).setValues([[p.cat, p.produit, p.qte, p.com, p.fait === true]]);
    modifs++;
    if (catAvant !== p.cat) logMajListeProduits_(sheet, l.row, p.cat);
  });
  return modifs;
}

function syncVideProduit_(sheet, row) {
  const R = DISP_CFG.RIDER;
  sheet.getRange(row, R.CAT, 1, R.FAIT).clearContent();
  sheet.getRange(row, SYNC_SRV.COL_ID_PRODUIT).clearContent();
  logMajListeProduits_(sheet, row, "");
}

// Signale les lignes invalides et les produits en conflit (A:E).
function syncSignalerProduits_(sheet, lignes, analyse, fusion) {
  const R = DISP_CFG.RIDER, nb = R.FAIT - R.CAT + 1;
  if (lignes.length) syncEffacerSignauxBloc_(sheet, lignes[0].row, lignes.length, R.CAT, nb);
  analyse.erreurs.forEach(e => syncSignaler_(sheet, e.row, R.CAT, nb, e.message));
  const ligneDe = {};
  lignes.forEach(l => { if (l.id) ligneDe[l.id] = l.row; });
  fusion.conflits.forEach(c => {
    const row = ligneDe[c.id];
    if (!row) return;
    c.champs.forEach(f => syncSignaler_(sheet, row, SYNC_SRV.COL_PRODUIT[f], 1, SYNC_SRV.MSG_CONFLIT));
  });
}

// Fiche -> Firestore, pour les produits d'une fiche (riders/{idArtiste}).
function syncSurRiders_(ss, nomFiche) {
  const sheet = ss.getSheetByName(nomFiche);
  if (!sheet) return null;
  const idArtiste = importIdDoc_(syncIdArtisteFiche_(sheet));
  if (!idArtiste) return null;
  const lignes = syncLireProduits_(sheet);
  let analyse = null;
  let docProduits = [];
  const calcul = actuel => {
    docProduits = (actuel && actuel.produits) || [];
    analyse = syncAnalyserProduits_(lignes, idArtiste, lignes.map(l => l.id).concat(docProduits.map(p => p.id)));
    analyse.fusion = syncFusionnerProduits_(docProduits, analyse.saisis, analyse.ignores, actuel ? actuel.sheetSyncMs : null);
    // Produits supprimés dans la fiche : copie dans archives (collection « archives ») AVANT de les retirer de Firestore.
    syncProduitsASupprimer_(docProduits, analyse.fusion.supprimes).forEach(p =>
      syncArchiver_("riders/" + idArtiste + "/produits/" + p.id, Object.assign({ idArtiste: idArtiste, sheet: nomFiche }, p)));
    return {
      champs: { idArtiste: idArtiste, sheet: nomFiche, produits: analyse.fusion.produits, sheetSyncMs: new Date(), aSynchroniserSheet: false },
      final: analyse.fusion.produits,
      supprimer: false
    };
  };
  syncEssayer_("riders/" + encodeURIComponent(idArtiste), calcul);
  // L'identifiant d'une ligne nouvelle est écrit en J avant de réécrire le bloc : sinon la ligne n'est pas reconnue
  // et le produit est recopié dans une autre ligne libre (doublon dans la fiche, puis dans Firestore).
  analyse.nouveaux.forEach(n => sheet.getRange(n.row, SYNC_SRV.COL_ID_PRODUIT).setValue(n.id));
  const modifs = syncEcrireProduits_(sheet, analyse.fusion.produits, analyse.ignores);
  syncSignalerProduits_(sheet, lignes, analyse, analyse.fusion);
  // Récapitulatifs hérités : seulement si la synchro a changé une cellule visible. Quand c'est l'utilisateur qui
  // modifie un produit, l'ancien onEdit 2026 s'en charge déjà.
  if (modifs > 0) logApresProduits_(ss, sheet);
  return { produits: analyse.fusion.produits.length, conflits: analyse.fusion.conflits.length, erreurs: analyse.erreurs.length };
}

// Firestore -> fiche, pour les produits d'un artiste : réécrit le bloc puis retire le marqueur.
function syncPousserRider_(ss, idArtiste) {
  const chemin = "riders/" + encodeURIComponent(idArtiste);
  const lu = syncLireDoc_(chemin);
  if (!lu || lu.champs.aSynchroniserSheet !== true) return false;
  const sheet = syncFicheDeArtiste_(ss, idArtiste);
  if (!sheet) return false;
  const produits = lu.champs.produits || [];
  const analyse = syncAnalyserProduits_(syncLireProduits_(sheet), idArtiste, produits.map(p => p.id));
  syncEcrireProduits_(sheet, produits, analyse.ignores);
  logApresProduits_(ss, sheet);
  return syncEcrireLot_([{
    chemin: chemin,
    champs: { aSynchroniserSheet: false, sheetSyncMs: new Date() },
    precondition: { updateTime: lu.majLe }
  }]);
}

function syncFicheDeArtiste_(ss, idArtiste) {
  return dispOngletsArtistes_(ss).find(s => importIdDoc_(syncIdArtisteFiche_(s)) === idArtiste) || null;
}

// Installation : identifiant (J) des produits existants, en-tête et colonne masquée. Appelé par dispPreparerFiches_.
function syncPreparerFiche_(sheet) {
  const F = DISP_CFG.FICHE, C = SYNC_SRV.COL_ID_PRODUIT;
  const nb = F.DERNIERE_LIGNE - F.PREMIERE_LIGNE + 1;
  sheet.getRange(F.PREMIERE_LIGNE - 1, C).setValue("ID ligne").setFontWeight("bold").setBackground("#d9d9d9");
  const idArtiste = importIdDoc_(syncIdArtisteFiche_(sheet));
  const lignes = syncLireProduits_(sheet);
  const ids = lignes.map(l => l.id);
  if (idArtiste) {
    lignes.forEach(l => {
      if (l.vide || l.id) return;
      const id = syncNouvelIdProduit_(idArtiste, ids);
      ids.push(id);
      sheet.getRange(l.row, C).setValue(id);
    });
  }
  sheet.getRange(F.PREMIERE_LIGNE, C, nb, 1).setFontColor("#999999");
  sheet.hideColumns(C);
}

// Heures (L, N) et pax (P) en texte : sans ce format, Sheets transforme « 25:99 » en 02:39 et « 2+1 » en 3,
// et la synchro ne voit plus l'erreur. Les valeurs déjà présentes sont réécrites telles qu'affichées (heures en HH:MM).
// Lancé par le menu « Heures et pax en texte », séparé de l'installation pour qu'elle reste rapide.
function syncFormatsFiches_(ss) {
  const F = DISP_CFG.FICHE;
  const nb = F.DERNIERE_LIGNE - F.PREMIERE_LIGNE + 1;
  let fiches = 0;
  dispOngletsArtistes_(ss).forEach(sheet => {
    [F.PU, F.DO, F.PAX].forEach(colonne => {
      const plage = sheet.getRange(F.PREMIERE_LIGNE, colonne, nb, 1);
      const affiche = plage.getDisplayValues().map(l => [colonne === F.PAX ? String(l[0]).trim() : dispHeureTexte_(l[0])]);
      plage.setNumberFormat("@");
      plage.setValues(affiche);
    });
    fiches++;
  });
  return fiches;
}

function syncFormatsMenu() {
  const ss = dispSs_();
  const res = dispAvecVerrou_(() => ({ ok: true, fiches: syncFormatsFiches_(ss) }));
  if (!res.ok) { SpreadsheetApp.getUi().alert("Impossible : " + res.message); return; }
  SpreadsheetApp.getUi().alert(res.fiches + " fiche(s) : heures et pax passés en texte.");
}

// ==========================================
// DÉCLENCHEURS ET API
// ==========================================

// ------------------------------------------
// File d'attente : une modification de cellule ne fait que noter « à envoyer ». L'envoi est fait en lot, par un
// seul traitement à la fois, quelques secondes après la dernière modification (ou par le déclencheur d'une minute).
// ------------------------------------------

// Appelé par dispOnEdit (déclencheur onEdit). Instantané : une écriture de propriété, sans verrou ni appel réseau.
// Renvoie ce qui a été noté (pour syncTraiterApresDelai_), ou null hors des zones synchronisées des fiches artistes.
function syncMarquerModification_(e) {
  if (!e || !e.range) return null;
  const range = e.range;
  const sheet = range.getSheet();
  const nom = sheet.getName();
  if (nom.charAt(0) === "_" || DISP_CFG.ONGLETS_EXCLUS.indexOf(nom) !== -1) return null;
  const F = DISP_CFG.FICHE, R = DISP_CFG.RIDER, C = SYNC_SRV.COL_ID_PRODUIT;
  const r1 = Math.max(range.getRow(), F.PREMIERE_LIGNE);
  const r2 = Math.min(range.getLastRow(), F.DERNIERE_LIGNE);
  if (r1 > r2) return null;
  const c1 = range.getColumn(), c2 = range.getLastColumn();
  const produits = (c1 <= R.FAIT && c2 >= R.CAT) || (c1 <= C && c2 >= C);
  const runs = c1 <= F.JOUR_FORCE && c2 >= F.SENS;
  if (!produits && !runs) return null;
  const horodatage = String(Date.now());
  const lot = {};
  if (produits) lot[syncCleProduits_(nom)] = horodatage;
  if (runs) for (let row = r1; row <= r2; row++) lot[syncCleRun_(nom, row)] = horodatage;
  PropertiesService.getScriptProperties().setProperties(lot);
  return { lot: lot, horodatage: horodatage };
}

// Fin du déclencheur onEdit : on attend un court instant. Si une modification plus récente est arrivée entre-temps,
// c'est son déclencheur qui enverra le tout (une rafale de modifications ne lance qu'un seul envoi). Sinon on envoie
// maintenant, si personne n'est déjà en train de le faire ; sinon le déclencheur d'une minute s'en charge.
function syncTraiterApresDelai_(marque) {
  const secours = secoursEtat_();
  if (secours.actif && !secours.retour) return; // mode secours : la modification reste notée, reprise au retour à la normale
  Utilities.sleep(SYNC_SRV.ATTENTE_MS);
  const props = PropertiesService.getScriptProperties().getProperties();
  const plusRecent = Object.keys(marque.lot).some(k => syncValeurFile_(props[k]).horodatage !== marque.horodatage);
  if (plusRecent) return;
  syncTraiterFile_(0);
}

// Envoie la file d'attente vers Firestore. Un seul traitement à la fois (verrou du script). attenteVerrou : attente
// maximale du verrou en ms ; 0 = ne pas attendre (le traitement en cours relit la file avant de finir, et le
// déclencheur d'une minute rattrape le reste). Ne signale rien dans les cellules : seules les erreurs de saisie le font.
function syncTraiterFile_(attenteVerrou) {
  const props = PropertiesService.getScriptProperties();
  if (syncFileDepuisProprietes_(props.getProperties()).nb === 0) return null;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(attenteVerrou)) return null;
  try {
    const ss = dispSs_();
    const debut = Date.now();
    const bilan = { produits: 0, runs: 0, echecs: 0 };
    for (let tour = 0; tour < SYNC_SRV.TOURS_MAX && Date.now() - debut < SYNC_SRV.DUREE_MAX_MS; tour++) {
      const file = syncFileDepuisProprietes_(props.getProperties());
      if (!file.nb) break;
      const echecs = syncTraiterTour_(ss, file, bilan, debut);
      bilan.echecs += echecs;
      if (echecs) break; // un élément en échec est repris au passage suivant, pas immédiatement
    }
    return bilan;
  } finally {
    lock.releaseLock();
  }
}

// Un tour : les produits fiche par fiche, puis tous les runs en attente avec une seule lecture des fiches.
// Renvoie le nombre d'échecs.
function syncTraiterTour_(ss, file, bilan, debut) {
  let echecs = 0;
  file.produits.forEach(nom => {
    if (Date.now() - debut > SYNC_SRV.DUREE_MAX_MS) return;
    const cle = syncCleProduits_(nom);
    try {
      syncSurRiders_(ss, nom);
      syncAcquitter_(file, [cle]);
      bilan.produits++;
    } catch (err) {
      echecs++;
      syncEchec_(ss, file, [cle], nom, err);
    }
  });

  const cles = [];
  const proprietes = [];
  Object.keys(file.runs).forEach(nom => {
    const sheet = ss.getSheetByName(nom);
    const props = file.runs[nom].map(ligne => syncCleRun_(nom, ligne));
    if (!sheet) { syncAcquitter_(file, props); return; } // fiche supprimée ou renommée : rien à envoyer
    try {
      syncAssurerIdsRuns_(sheet, file.runs[nom]).forEach(c => { if (cles.indexOf(c) === -1) cles.push(c); });
      Array.prototype.push.apply(proprietes, props);
    } catch (err) {
      echecs++;
      syncEchec_(ss, file, props, nom, err);
    }
  });
  if (proprietes.length) {
    try {
      // Runs dont la ligne a été effacée en entier (identifiant compris) : ils n'ont plus de clé dans la fiche,
      // on les retrouve en comparant avec Firestore. Ils seront archivés puis supprimés.
      syncRunsDisparusFiches_(ss, Object.keys(file.runs)).forEach(c => { if (cles.indexOf(c) === -1) cles.push(c); });
      if (cles.length) syncRunsSurEdition_(ss, cles);
      syncAcquitter_(file, proprietes);
      bilan.runs += cles.length;
    } catch (err) {
      echecs++;
      syncEchec_(ss, file, proprietes, "runs", err);
    }
  }
  return echecs;
}

// Acquitte des éléments de la file : seulement ceux qui n'ont pas été modifiés depuis qu'on les a lus
// (une modification arrivée pendant l'envoi reste dans la file).
function syncAcquitter_(file, cles) {
  const props = PropertiesService.getScriptProperties();
  const actuel = props.getProperties();
  cles.forEach(k => { if (actuel[k] === file.valeurs[k]) props.deleteProperty(k); });
}

// Échec : l'élément reste dans la file pour le passage suivant. Après TENTATIVES_MAX échecs on l'abandonne et on le note
// dans _Journal, pour ne pas recommencer indéfiniment.
function syncEchec_(ss, file, cles, nom, err) {
  console.error("Synchro « " + nom + " » : " + err.message);
  const props = PropertiesService.getScriptProperties();
  let abandon = false;
  cles.forEach(k => {
    const lu = syncValeurFile_(file.valeurs[k]);
    const echecs = lu.echecs + 1;
    const inchange = props.getProperty(k) === file.valeurs[k];
    if (echecs >= SYNC_SRV.TENTATIVES_MAX) {
      abandon = true;
      if (inchange) props.deleteProperty(k);
    } else if (inchange) {
      props.setProperty(k, lu.horodatage + "|" + echecs);
    }
  });
  if (abandon) {
    try {
      dispFeuilleJournal_(ss).appendRow([new Date(), "synchro", nom, "", "Synchro abandonnée après " + SYNC_SRV.TENTATIVES_MAX + " essais", "", "", err.message]);
    } catch (e2) {
      console.error("Synchro : journal : " + e2.message);
    }
  }
}

// Déclencheur toutes les minutes : vide la file d'attente des fiches (si elle n'est pas vide), puis, toutes les 5 min,
// écrit dans les fiches ce que l'appli a changé et qui n'y est pas encore (aSynchroniserSheet).
function syncPasseriodique() {
  const secours = secoursEtat_();
  // En secours (Firestore supposé en panne), les fiches sont la référence : on ne vide pas la file, sinon les éléments
  // seraient abandonnés après 8 échecs. Le retour à la normale remet toutes les fiches dans la file.
  if (secours.actif && !secours.retour) return { secours: true };
  const envoi = syncTraiterFile_(25000);
  if (secours.retour) { secoursVerifierRetour_(); return { envoi: envoi, retour: true }; } // rouvre l'appli quand la file est vide
  const props = PropertiesService.getScriptProperties();
  if (Date.now() - (Number(props.getProperty(SYNC_SRV.PROP_PASSAGE)) || 0) < 270000) return { envoi: envoi };
  props.setProperty(SYNC_SRV.PROP_PASSAGE, String(Date.now()));
  const retour = dispAvecVerrou_(() => {
    const ss = dispSs_();
    const rapport = { runs: 0, riders: 0, erreurs: 0 };
    syncEnAttenteFirestore_("runs").forEach(id => {
      try { if (syncPousserRun_(ss, id)) rapport.runs++; } catch (err) { rapport.erreurs++; console.error("Synchro run « " + id + " » : " + err.message); }
    });
    syncEnAttenteFirestore_("riders").forEach(idArtiste => {
      try { if (syncPousserRider_(ss, idArtiste)) rapport.riders++; } catch (err) { rapport.erreurs++; console.error("Synchro produits « " + idArtiste + " » : " + err.message); }
    });
    return rapport;
  });
  if (retour && retour.ok === false) props.deleteProperty(SYNC_SRV.PROP_PASSAGE); // verrou occupé : on réessaie à la minute suivante
  return { envoi: envoi, retour: retour };
}

// API (action « synchroRun ») : écrit tout de suite un run modifié dans l'appli vers sa fiche.
// autorise : rôle statut ou édition des runs ; sinon le runner ne peut synchroniser que son propre run.
function syncRunApi_(cle, user, autorise) {
  const id = importIdDoc_(cle);
  const lu = syncLireDoc_("runs/" + encodeURIComponent(id));
  if (!lu) return { ok: false, message: "Run introuvable." };
  if (!autorise && !(user.runner && lu.champs.runner === user.runner)) {
    return { ok: false, message: "Ton compte n'a pas accès à cette action." };
  }
  return dispAvecVerrou_(() => ({ ok: true, poussé: syncPousserRun_(dispSs_(), id) }));
}

// Menu « Renvoyer toutes les fiches vers l'appli » (mise en place, ou après un nettoyage). Ne fait que remplir la
// file d'attente : l'envoi est fait par le déclencheur d'une minute, par lots. Un produit ou un run déjà présent dans
// l'appli est arbitré comme une modification de la fiche (l'appli gagne en cas de conflit).
function syncImporterRiders() {
  const fiches = syncProgrammerToutesFiches_();
  SpreadsheetApp.getUi().alert(fiches + " fiche(s) programmée(s) pour l'envoi.\n\n" +
    "L'envoi se fait par lots, en une à quelques minutes, sans rien afficher. Les erreurs de saisie apparaissent en rouge dans les fiches.");
}

// Met toutes les fiches dans la file d'attente (produits + runs). Renvoie le nombre de fiches. Sert au menu ci-dessus
// et au retour à la normale après le mode secours (secoursDesactiver_).
function syncProgrammerToutesFiches_() {
  const ss = dispSs_();
  const F = DISP_CFG.FICHE;
  const nb = F.DERNIERE_LIGNE - F.PREMIERE_LIGNE + 1;
  const horodatage = String(Date.now());
  const lot = {};
  let fiches = 0;
  dispOngletsArtistes_(ss).forEach(sheet => {
    if (!syncIdArtisteFiche_(sheet)) return;
    const nom = sheet.getName();
    lot[syncCleProduits_(nom)] = horodatage;
    sheet.getRange(F.PREMIERE_LIGNE, F.SENS, nb, DISP_NB_COLS_LIGNE).getDisplayValues().forEach((v, i) => {
      if (!dispLigneLibre_(v)) lot[syncCleRun_(nom, F.PREMIERE_LIGNE + i)] = horodatage;
    });
    fiches++;
  });
  PropertiesService.getScriptProperties().setProperties(lot);
  return fiches;
}

// Menu « Installer le déclencheur de synchro » : crée seulement le déclencheur d'une minute (l'installation complète
// est longue). À lancer une fois, et après chaque nouvelle copie du classeur.
function syncInstallerDeclencheur() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === "syncPasseriodique")
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("syncPasseriodique").timeBased().everyMinutes(1).create();
  SpreadsheetApp.getUi().alert("Déclencheur de synchro installé (toutes les minutes).");
}
