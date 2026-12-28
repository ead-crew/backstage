/**
 * DISPATCH WEB - SERVEUR
 * Fonctions appelées par l'API de l'appli (Api_Serveur.gs, jeton obligatoire).
 * Pas de doGet ni de page HtmlService : le déploiement est public (« Tout le monde ») et toute fonction
 * sans « _ » final serait appelable sans authentification via google.script.run.
 * Lecture/écriture dans les fiches artistes, contrôle des modifications simultanées (etag),
 * journal, présence, puis mise à jour de _Recap Runs (immédiate) et _Dashboard Runs (sous 1 min)
 * avec les fonctions 2026 existantes (syncRecapRunsBatch, reconstruireDashboardRuns).
 */

const DISP_PROP_SS = "DISP_SS_ID";
const DISP_PROP_VERSION = "DISP_VERSION";
const DISP_PROP_DASHBOARD = "DISP_DASHBOARD_A_REFAIRE";
const DISP_PROP_PRODUITS = "DISP_PRODUITS_A_REFAIRE";
const DISP_NB_COLS_LIGNE = DISP_CFG.FICHE.JOUR_FORCE - DISP_CFG.FICHE.SENS + 1; // K:X

// ==========================================
// DONNÉES
// ==========================================

function dispGetData_() {
  const ss = dispSs_();
  const lu = dispLireFiches_(ss);
  if (lu.lignes.some(l => !l.id)) {
    dispAssurerIds_(ss, lu.lignes.filter(l => !l.id));
  }
  const refs = dispChargerReferentiels_(ss);
  const runs = dispAnalyser_(dispRegrouper_(lu.lignes), refs);

  return {
    version: dispVersion_(),
    utilisateur: dispUtilisateur_(),
    artistes: lu.artistes,
    runs: runs.map(dispSerialiser_),
    runners: Object.keys(refs.runners).map(n => ({ nom: n, type: refs.runners[n].type, couleur: refs.runners[n].couleur,
      tel: refs.runners[n].tel, service: refs.runners[n].service, pause: refs.runners[n].pause,
      plaque: refs.runners[n].plaque, modele: refs.runners[n].modele })),
    geoEnvoiSecondes: DISP_CFG.GEO_ENVOI_SECONDES,
    geoConduiteSecondes: DISP_CFG.GEO_CONDUITE_SECONDES,
    lieux: refs.lieux,
    adresses: refs.adresses,
    lieuFestival: DISP_CFG.LIEU_FESTIVAL,
    jours: Object.keys(DISP_CFG.JOURS_FESTIVAL).map(j => ({ cle: j, court: j.slice(0, 3), date: DISP_CFG.JOURS_FESTIVAL[j] })),
    statuts: DISP_CFG.STATUTS,
    sens: DISP_CFG.SENS,
    trajets: refs.trajets,
    trajetDefaut: DISP_CFG.TRAJET_DEFAUT_MIN,
    pollSecondes: DISP_CFG.POLL_SECONDES,
    loges: logReferentiels_(ss)
  };
}

function dispPoll_() {
  const moi = dispUtilisateur_();
  const cache = CacheService.getScriptCache();
  const maintenant = Date.now();
  const presence = JSON.parse(cache.get("disp_presence") || "{}");
  presence[moi] = maintenant;
  Object.keys(presence).forEach(u => {
    if (maintenant - presence[u] > DISP_CFG.PRESENCE_SECONDES * 1000) delete presence[u];
  });
  cache.put("disp_presence", JSON.stringify(presence), 300);
  return { version: dispVersion_(), presence: Object.keys(presence) };
}

// ==========================================
// ÉCRITURES (appelées par la page)
// ==========================================

function dispEnregistrerRun_(req) {
  return dispAvecVerrou_(() => {
    const ss = dispSs_();
    const lignes = req.artistes.map(a => dispLocaliser_(ss, a));
    if (lignes.some(l => !l)) return { ok: false, message: "Run introuvable dans une fiche. La page va se recharger." };

    const avant = dispLireLigne_(lignes[0]);
    if (dispEtag_(avant) !== req.etag) {
      return { ok: false, conflit: true, message: "Ce run vient d'être modifié par quelqu'un d'autre. Les nouvelles valeurs sont affichées." };
    }

    const refs = dispChargerReferentiels_(ss);
    const valeurs = dispValiderChamps_(req.champs, refs);
    if (valeurs.erreur) return { ok: false, message: valeurs.erreur };

    lignes.forEach(l => {
      const jourForce = dispJourForce_(valeurs, l.jourShow, lignes.length > 1);
      dispEcrireLigne_(l, valeurs, jourForce);
    });

    dispJournaliser_(ss, lignes, req.key, "modification", avant,
      Object.assign({}, valeurs, { jourForce: dispJourForce_(valeurs, lignes[0].jourShow, lignes.length > 1) }));
    dispApresEcriture_(ss, lignes.map(l => l.sheet.getName()));
    dispNotifierSiPossible_({ type: "modif", avant, apres: valeurs, artistes: dispNomsArtistes_(lignes),
      jour: valeurs.jour || dispJourDuRun_(lignes[0].jourShow, valeurs.sens, dispParseHeure_(valeurs.pu), valeurs.commentaire, ""),
      jourAvant: dispJourDuRun_(lignes[0].jourShow, avant.sens, dispParseHeure_(avant.pu), avant.commentaire, avant.jourForce) });
    return { ok: true };
  });
}

// Changement de statut seul (boutons du runner). runnerAutorise : si fourni, le run doit lui être attribué.
function dispChangerStatut_(req, runnerAutorise) {
  if (DISP_CFG.STATUTS.indexOf(req.statut) === -1) return { ok: false, message: "Statut invalide." };
  return dispAvecVerrou_(() => {
    const ss = dispSs_();
    const lignes = req.artistes.map(a => dispLocaliser_(ss, a));
    if (lignes.some(l => !l)) return { ok: false, message: "Run introuvable dans une fiche. Rafraîchis." };

    const avant = dispLireLigne_(lignes[0]);
    if (runnerAutorise && avant.runner !== runnerAutorise) return { ok: false, message: "Ce run n'est plus attribué à toi." };
    // Même règle que firestore.rules : un runner n'annule pas un run et ne rouvre pas un run annulé (c'est le dispatch).
    if (runnerAutorise && (req.statut === DISP_CFG.STATUT_ANNULE || avant.statut === DISP_CFG.STATUT_ANNULE)) {
      return { ok: false, message: "Seul le dispatch annule ou rouvre un run." };
    }
    if (avant.statut === req.statut) return { ok: true };

    lignes.forEach(l => l.sheet.getRange(l.row, DISP_CFG.FICHE.STATUT).setValue(req.statut));
    const apres = Object.assign({}, avant, { statut: req.statut });
    dispJournaliser_(ss, lignes, req.key, "statut", avant, apres);
    dispApresEcriture_(ss, lignes.map(l => l.sheet.getName()));
    dispNotifierSiPossible_({ type: "statut", key: req.key, avant, apres, artistes: dispNomsArtistes_(lignes),
      jour: dispJourDuRun_(lignes[0].jourShow, avant.sens, dispParseHeure_(avant.pu), avant.commentaire, avant.jourForce) });
    const repris = (req.statut === "En Route" || req.statut === "Artiste OK") && dispReprendreSiPause_(apres.runner);
    return { ok: true, repris };
  });
}

// Un runner qui part sur un run n'est plus en pause (pause manuelle de la barre de service de l'appli).
function dispReprendreSiPause_(runner) {
  if (typeof geoEtat_ !== "function" || !runner) return false;
  try {
    const etat = geoEtat_(runner);
    if (!etat.service || !etat.pause) return false;
    return geoPause_(runner, { pause: false }).ok;
  } catch (err) {
    console.error("Reprise après pause : " + err.message);
    return false;
  }
}

function dispAjouterRun_(req) {
  return dispAvecVerrou_(() => {
    const ss = dispSs_();
    const sheet = ss.getSheetByName(req.sheet);
    if (!sheet) return { ok: false, message: "Fiche introuvable : " + req.sheet };

    const refs = dispChargerReferentiels_(ss);
    const valeurs = dispValiderChamps_(req.champs, refs);
    if (valeurs.erreur) return { ok: false, message: valeurs.erreur };

    const ligne = dispCreerLigne_(sheet, valeurs, "", false);
    if (!ligne) return { ok: false, message: "Plus de ligne libre dans le bloc RUNS de " + req.sheet + " (lignes 17 à 67)." };

    dispJournaliser_(ss, [ligne], ligne.id, "création", null, valeurs);
    dispApresEcriture_(ss, [req.sheet]);
    dispNotifierSiPossible_({ type: "creation", avant: null, apres: valeurs, artistes: dispNomsArtistes_([ligne]),
      jour: valeurs.jour || dispJourDuRun_(ligne.jourShow, valeurs.sens, dispParseHeure_(valeurs.pu), valeurs.commentaire, "") });
    return { ok: true, id: ligne.id };
  });
}

function dispLierArtiste_(req) {
  return dispAvecVerrou_(() => {
    const ss = dispSs_();
    const lignes = req.artistes.map(a => dispLocaliser_(ss, a));
    if (lignes.some(l => !l)) return { ok: false, message: "Run introuvable dans une fiche. La page va se recharger." };
    if (req.artistes.some(a => a.sheet === req.sheetCible)) return { ok: false, message: "Cet artiste est déjà sur ce run." };

    const cible = ss.getSheetByName(req.sheetCible);
    if (!cible) return { ok: false, message: "Fiche introuvable : " + req.sheetCible };

    const avant = dispLireLigne_(lignes[0]);
    if (dispEtag_(avant) !== req.etag) {
      return { ok: false, conflit: true, message: "Ce run vient d'être modifié par quelqu'un d'autre. Recharge avant de le lier." };
    }

    const groupe = avant.groupe || req.key;
    const valeurs = Object.assign({}, avant, { jour: req.jour });
    lignes.forEach(l => {
      l.sheet.getRange(l.row, DISP_CFG.FICHE.GROUPE).setValue(groupe);
      l.sheet.getRange(l.row, DISP_CFG.FICHE.JOUR_FORCE).setValue(req.jour || "");
    });
    const nouvelle = dispCreerLigne_(cible, valeurs, groupe, true);
    if (!nouvelle) return { ok: false, message: "Plus de ligne libre dans la fiche " + req.sheetCible + "." };

    dispJournaliser_(ss, lignes.concat([nouvelle]), groupe, "lien artiste", null, { artiste: req.sheetCible });
    dispApresEcriture_(ss, lignes.map(l => l.sheet.getName()).concat([req.sheetCible]));
    return { ok: true };
  });
}

// ==========================================
// DÉCLENCHEURS
// ==========================================

function dispOnEdit(e) {
  if (!e || !e.range) return;
  // Synchro avec l'appli (Sync_Serveur.gs) : on note seulement la modification (instantané). L'envoi se fait à la fin
  // de ce déclencheur. Une erreur ici ne doit pas empêcher le reste du déclencheur.
  let marque = null;
  try {
    if (typeof syncMarquerModification_ === "function") marque = syncMarquerModification_(e);
  } catch (err) {
    console.error("Synchro : " + err.message);
  }
  const nom = e.range.getSheet().getName();
  if (nom === DISP_CFG.SHEET_JOURNAL) return;
  if (!nom.startsWith("_") || nom === "_Recap Runs" || nom === DISP_CFG.SHEET_RUNNERS || nom === DISP_CFG.SHEET_TRAJETS || nom === DISP_CFG.SHEET_INDISPOS) {
    dispIncrementerVersion_();
  }
  if (!nom.startsWith("_") || nom === DISP_CFG.SHEET_RUNNERS) {
    PropertiesService.getScriptProperties().setProperty(DISP_PROP_DASHBOARD, "1");
  }
  // Envoi vers l'appli, en dernier : il attend quelques secondes pour regrouper une rafale de modifications.
  if (marque) {
    try {
      syncTraiterApresDelai_(marque);
    } catch (err) {
      console.error("Synchro : " + err.message);
    }
  }
}

function dispOnChange() {
  dispIncrementerVersion_();
}

// Déclencheur toutes les minutes : reconstruit _Dashboard Runs, _Recap Hotel et _Bon de Commande Produits
// seulement si l'appli a écrit quelque chose (ces reconstructions relisent tout le classeur).
function dispRafraichirSiBesoin() {
  const props = PropertiesService.getScriptProperties();
  const dashboard = props.getProperty(DISP_PROP_DASHBOARD);
  const produits = props.getProperty(DISP_PROP_PRODUITS);
  if (!dashboard && !produits) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return;
  try {
    if (dashboard) {
      props.deleteProperty(DISP_PROP_DASHBOARD);
      if (typeof dispConstruireDashboard === "function") dispConstruireDashboard();
      else if (typeof reconstruireDashboardRuns === "function") reconstruireDashboardRuns();
    }
    if (produits) {
      props.deleteProperty(DISP_PROP_PRODUITS);
      if (typeof syncRecapHotel === "function") syncRecapHotel();
      if (typeof syncBonDeCommande === "function") syncBonDeCommande();
    }
  } finally {
    lock.releaseLock();
  }
}

// ==========================================
// LECTURE DES FICHES
// ==========================================

function dispOngletsArtistes_(ss) {
  return ss.getSheets().filter(s => {
    const n = s.getName();
    return !n.startsWith("_") && DISP_CFG.ONGLETS_EXCLUS.indexOf(n) === -1;
  });
}

function dispLireFiches_(ss) {
  const F = DISP_CFG.FICHE;
  const artistes = [];
  const lignes = [];

  const largeur = Math.max(F.JOUR_FORCE, 12, DISP_CFG.RIDER.REPAS_JOUR, DISP_CFG.RIDER.REPAS_HEURE); // 12 = colonne L (immatriculations)
  const hauteur = F.DERNIERE_LIGNE;

  dispOngletsArtistes_(ss).forEach(sheet => {
    const data = sheet.getRange(1, 1, Math.min(hauteur, sheet.getMaxRows()), Math.min(largeur, sheet.getMaxColumns())).getDisplayValues();
    const cell = a1 => {
      const r = sheet.getRange(a1);
      return String(data[r.getRow() - 1][r.getColumn() - 1]).trim();
    };
    const idArtiste = cell(DISP_CFG.CELL_ID_ARTISTE);
    if (!idArtiste) return;

    const plage = (debut, fin) => [dispHeureTexte_(cell(debut)), dispHeureTexte_(cell(fin))].filter(Boolean).join(" - ");
    const langue = cell(DISP_CFG.CELL_LANGUE);
    const artiste = {
      sheet: sheet.getName(),
      nom: cell(DISP_CFG.CELL_NOM) || sheet.getName(),
      idArtiste,
      stage: cell(DISP_CFG.CELL_STAGE),
      jourShow: cell(DISP_CFG.CELL_JOUR_SHOW),
      hotel: cell(DISP_CFG.CELL_HOTEL),
      show: plage(DISP_CFG.CELL_SHOW, DISP_CFG.CELL_SHOW_FIN),
      soundcheck: plage(DISP_CFG.CELL_SOUND, DISP_CFG.CELL_SOUND_FIN),
      getIn: dispHeureTexte_(cell(DISP_CFG.CELL_GET_IN)).replace(/^0?0:00$/, ""),
      contact: [cell(DISP_CFG.CELL_TEL), cell(DISP_CFG.CELL_CONTACT)].filter(Boolean).join("\n"),
      comRuns: cell(DISP_CFG.CELL_COM_RUNS),
      comLoges: cell(DISP_CFG.CELL_COM_LOGES),
      comAutres: [langue && "Langue : " + langue, cell(DISP_CFG.CELL_COM_AUTRES)].filter(Boolean).join("\n"),
      tel: cell(DISP_CFG.CELL_TEL),
      infosContact: cell(DISP_CFG.CELL_CONTACT),
      langue,
      autres: cell(DISP_CFG.CELL_COM_AUTRES),
      loge: cell(DISP_CFG.CELL_LOGE),
      vehicule: cell(DISP_CFG.CELL_VEHICULE),
      immat: cell(DISP_CFG.CELL_IMMAT),
      installation: dispHeureTexte_(cell(DISP_CFG.CELL_INSTALLATION)),
      backstage: dispHeureTexte_(cell(DISP_CFG.CELL_BACKSTAGE))
    };
    Object.assign(artiste, logLireBlocs_(data), { vehicules: dispLireVehicules_(artiste.immat) });
    artistes.push(artiste);

    for (let row = F.PREMIERE_LIGNE; row <= F.DERNIERE_LIGNE; row++) {
      const l = dispObjetLigne_(data[row - 1].slice(F.SENS - 1, F.JOUR_FORCE));
      if (!l.sens && !l.pu && !l.lieuPu) continue;
      lignes.push(Object.assign(l, { sheet: sheet.getName(), row, nom: artiste.nom, idArtiste, jourShow: artiste.jourShow }));
    }
  });

  artistes.sort((a, b) => dispOrdreJour_(a.jourShow) - dispOrdreJour_(b.jourShow) || a.nom.localeCompare(b.nom));
  return { artistes, lignes };
}

// Cellule L11 : « AA-123-BB (Camion); CC-456-DD (Van, accès backstage) » -> [{ plaque, modele }]. Le type entre parenthèses est facultatif.
function dispLireVehicules_(texte) {
  return String(texte || "").split(/[;\n]+/).map(part => {
    const m = part.trim().match(/^([^(]*?)\s*(?:\((.*?)\)?)?\s*$/);
    return m ? { plaque: m[1].trim().toUpperCase(), modele: (m[2] || "").trim() } : null;
  }).filter(v => v && v.plaque);
}

// Inverse : [{ plaque, modele }] -> texte de la cellule L11.
function dispEcrireVehicules_(vehicules) {
  return (vehicules || []).filter(v => v && String(v.plaque || "").trim())
    .map(v => String(v.plaque).trim().toUpperCase() + (String(v.modele || "").trim() ? " (" + String(v.modele).trim().replace(/[;()]/g, " ") + ")" : "")).join("; ");
}

// Tableau K:X (display values) -> objet ligne
function dispObjetLigne_(v) {
  const F = DISP_CFG.FICHE;
  const g = c => String(v[c - F.SENS] || "").trim();
  return {
    sens: g(F.SENS), pu: g(F.PU), lieuPu: g(F.LIEU_PU), do: g(F.DO), lieuDo: g(F.LIEU_DO),
    pax: g(F.PAX), statut: g(F.STATUT), runner: g(F.RUNNER), commentaire: g(F.COMMENTAIRE),
    id: g(F.ID), groupe: g(F.GROUPE), jourForce: g(F.JOUR_FORCE)
  };
}

function dispRegrouper_(lignes) {
  const parCle = {};
  const runs = [];
  lignes.forEach(l => {
    const cle = l.groupe || l.id;
    const etag = dispEtag_(l);
    const membre = { nom: l.nom, sheet: l.sheet, row: l.row, id: l.id };
    if (parCle[cle]) {
      parCle[cle].artistes.push(membre);
      if (etag !== parCle[cle].etag) parCle[cle].incoherent = true;
      return;
    }
    const puMin = dispParseHeure_(l.pu);
    const run = {
      key: cle, groupe: l.groupe, artistes: [membre], etag,
      sens: l.sens, pu: l.pu ? dispFormatHeure_(puMin === null ? 0 : puMin) : "", puMin,
      do: l.do, doMin: dispParseHeure_(l.do), lieuPu: l.lieuPu, lieuDo: l.lieuDo,
      pax: dispNombrePax_(l.pax), paxTexte: l.pax, statut: l.statut || DISP_CFG.STATUTS[0], runner: l.runner,
      commentaire: l.commentaire, jourForce: l.jourForce,
      jour: dispJourDuRun_(l.jourShow, l.sens, puMin, l.commentaire, l.jourForce)
    };
    if (run.doMin !== null) run.do = dispFormatHeure_(run.doMin);
    parCle[cle] = run;
    runs.push(run);
  });
  return runs;
}

function dispSerialiser_(r) {
  const s = String(r.sens).toLowerCase();
  return {
    key: r.key, groupe: r.groupe, artistes: r.artistes, etag: r.etag,
    zone: (s.startsWith("dép") || s.startsWith("dep")) ? "dep" : "arr",
    sens: r.sens, jour: r.jour, pu: r.pu, do: r.do, lieuPu: r.lieuPu, lieuDo: r.lieuDo,
    pax: r.paxTexte, statut: r.statut, runner: r.runner, commentaire: r.commentaire,
    debutMs: r.debut ? r.debut.getTime() : null,
    finMs: r.fin ? r.fin.getTime() : null,
    alertes: r.alertes, dispos: r.dispos.map(d => ({ nom: d.nom, etat: d.etat, texte: d.texte })),
    suggestion: r.suggestion, conflit: r.conflit
  };
}

function dispChargerReferentiels_(ss) {
  const refs = { runners: {}, lieux: [], adresses: {}, trajets: {}, indispos: [] };

  const runners = ss.getSheetByName(DISP_CFG.SHEET_RUNNERS);
  if (runners && runners.getLastRow() > 1) {
    let etats = {};
    try { if (typeof geoEtats_ === "function") etats = geoEtats_(); } catch (err) { etats = {}; }
    const C = DISP_CFG;
    const nbCol = Math.min(Math.max(5, C.RUNNERS_COL_PLAQUE, C.RUNNERS_COL_MODELE), runners.getMaxColumns());
    runners.getRange(2, 1, runners.getLastRow() - 1, nbCol).getDisplayValues().forEach(v => {
      const [nom, type, places, couleur, tel] = v;
      const n = String(nom).trim();
      if (!n) return;
      const etat = etats[n] || {};
      refs.runners[n] = {
        type: String(type).trim(), places: Number(places) || 0, couleur: String(couleur || "#cccccc").trim(),
        tel: String(tel || "").trim(), service: !!etat.service, pause: !!(etat.service && etat.pause),
        plaque: String(v[C.RUNNERS_COL_PLAQUE - 1] || "").trim().toUpperCase(), modele: String(v[C.RUNNERS_COL_MODELE - 1] || "").trim()
      };
    });
  }

  const lieux = ss.getSheetByName(DISP_CFG.SHEET_LIEUX);
  if (lieux && lieux.getLastRow() > 1) {
    lieux.getRange(2, 1, lieux.getLastRow() - 1, 2).getValues().forEach(([lieu, adresse]) => {
      const nom = String(lieu).trim();
      if (!nom) return;
      refs.lieux.push(nom);
      if (adresse) refs.adresses[nom] = String(adresse).trim();
    });
  }

  const trajets = ss.getSheetByName(DISP_CFG.SHEET_TRAJETS);
  if (trajets && trajets.getLastRow() > 1) {
    const m = trajets.getDataRange().getValues();
    for (let i = 1; i < m.length; i++) {
      const de = String(m[i][0]).trim();
      if (!de) continue;
      refs.trajets[de] = {};
      for (let j = 1; j < m[0].length; j++) {
        const minutes = Number(m[i][j]);
        if (m[0][j] && minutes > 0) refs.trajets[de][String(m[0][j]).trim()] = minutes;
      }
    }
  }

  const indispos = ss.getSheetByName(DISP_CFG.SHEET_INDISPOS);
  if (indispos && indispos.getLastRow() > 1) {
    const rg = indispos.getRange(2, 1, indispos.getLastRow() - 1, 5);
    const vals = rg.getValues();
    const disp = rg.getDisplayValues();
    vals.forEach((row, i) => {
      const date = row[1] instanceof Date ? row[1] : null;
      const de = dispParseHeure_(disp[i][2]);
      const a = dispParseHeure_(disp[i][3]);
      if (!row[0] || !date || de === null || a === null) return;
      refs.indispos.push({
        runner: String(row[0]).trim(),
        debut: dispCombiner_(date, de),
        fin: dispCombiner_(date, a <= de ? a + 1440 : a),
        motif: String(row[4] || "").trim()
      });
    });
  }
  return refs;
}

// ==========================================
// OUTILS D'ÉCRITURE
// ==========================================

function dispAvecVerrou_(fn) {
  const lock = LockService.getScriptLock();
  // « occupe » : rien n'a été écrit, l'appli peut renvoyer la même requête sans risque (app.js, api()).
  if (!lock.tryLock(15000)) return { ok: false, occupe: true, message: "Quelqu'un d'autre enregistre en ce moment. Réessaie dans quelques secondes." };
  try {
    return fn();
  } catch (err) {
    console.error("Dispatch : " + err.message + "\n" + err.stack);
    return { ok: false, message: "Erreur pendant l'enregistrement : " + err.message };
  } finally {
    lock.releaseLock();
  }
}

// Retrouve la ligne d'un run par son ID (colonne V), même si la fiche a été triée depuis le chargement.
function dispLocaliser_(ss, a) {
  const F = DISP_CFG.FICHE;
  const sheet = ss.getSheetByName(a.sheet);
  if (!sheet) return null;
  let row = a.row;
  if (String(sheet.getRange(row, F.ID).getDisplayValue()).trim() !== a.id) {
    const ids = sheet.getRange(F.PREMIERE_LIGNE, F.ID, F.DERNIERE_LIGNE - F.PREMIERE_LIGNE + 1, 1).getDisplayValues();
    const idx = ids.findIndex(v => String(v[0]).trim() === a.id);
    if (idx === -1) return null;
    row = F.PREMIERE_LIGNE + idx;
  }
  return { sheet, row, id: a.id, jourShow: String(sheet.getRange(DISP_CFG.CELL_JOUR_SHOW).getDisplayValue()).trim() };
}

function dispLireLigne_(l) {
  const v = l.sheet.getRange(l.row, DISP_CFG.FICHE.SENS, 1, DISP_NB_COLS_LIGNE).getDisplayValues()[0];
  return dispObjetLigne_(v);
}

function dispValiderChamps_(c, refs) {
  const puMin = dispParseHeure_(c.pu);
  if (puMin === null) return { erreur: "Heure de pick-up invalide (format 14:20)." };
  let doMin = c.do ? dispParseHeure_(c.do) : null;
  if (c.do && doMin === null) return { erreur: "Heure de drop-off invalide (format 14:50)." };
  if (!c.lieuPu || !c.lieuDo) return { erreur: "Choisis le lieu de pick-up et le lieu de drop-off." };
  if (doMin === null) doMin = (puMin + dispTrajet_(refs, c.lieuPu, c.lieuDo)) % 1440;
  if (DISP_CFG.SENS.indexOf(c.sens) === -1) return { erreur: "Sens invalide." };
  if (c.statut && DISP_CFG.STATUTS.indexOf(c.statut) === -1) return { erreur: "Statut invalide." };
  if (c.runner && !refs.runners[c.runner]) return { erreur: "Runner inconnu : " + c.runner + ". Ajoute-le dans _Runners." };
  if (c.jour && !DISP_CFG.JOURS_FESTIVAL[c.jour]) return { erreur: "Jour invalide." };
  // Le pax est du texte libre (« 2 », « 2+1 », « 3 + chauffeur ») : on le garde tel quel.
  const pax = c.pax === "" || c.pax === null || c.pax === undefined ? "" : String(c.pax).trim();

  return {
    sens: c.sens, pu: dispFormatHeure_(puMin), lieuPu: c.lieuPu, do: dispFormatHeure_(doMin), lieuDo: c.lieuDo,
    pax: pax, statut: c.statut || DISP_CFG.STATUTS[0], runner: c.runner || DISP_CFG.RUNNER_A_ATTRIBUER,
    commentaire: String(c.commentaire || "").trim(), jour: c.jour || ""
  };
}

// Jour forcé seulement si différent de la règle automatique (toujours écrit pour un run partagé).
function dispJourForce_(valeurs, jourShow, partage) {
  if (!valeurs.jour) return "";
  if (partage) return valeurs.jour;
  const auto = dispJourDuRun_(jourShow, valeurs.sens, dispParseHeure_(valeurs.pu), valeurs.commentaire, "");
  return valeurs.jour === auto ? "" : valeurs.jour;
}

function dispEcrireLigne_(l, v, jourForce) {
  const F = DISP_CFG.FICHE;
  l.sheet.getRange(l.row, F.SENS, 1, F.COMMENTAIRE - F.SENS + 1).setValues([[
    v.sens, v.pu, v.lieuPu, v.do, v.lieuDo, v.pax, v.statut, v.runner, v.commentaire
  ]]);
  l.sheet.getRange(l.row, F.JOUR_FORCE).setValue(jourForce);
}

// Ligne libre : aucune donnée de run dans K à S, à part les valeurs par défaut (statut « A faire », runner « TODO »
// que la fiche contient sur toutes les lignes), et pas d'ID en V. Une ligne avec un runner précis sans horaire reste bloquée.
function dispLigneLibre_(v) {
  const F = DISP_CFG.FICHE;
  const defauts = {};
  defauts[F.STATUT - F.SENS] = DISP_CFG.STATUTS[0];
  defauts[F.RUNNER - F.SENS] = DISP_CFG.RUNNER_A_ATTRIBUER;
  const contenu = v.slice(0, F.COMMENTAIRE - F.SENS + 1).every((x, i) => {
    const t = String(x).trim();
    return t === "" || t === defauts[i];
  });
  return contenu && !String(v[F.ID - F.SENS]).trim();
}

function dispCreerLigne_(sheet, valeurs, groupe, partage) {
  const F = DISP_CFG.FICHE;
  const nb = F.DERNIERE_LIGNE - F.PREMIERE_LIGNE + 1;
  const bloc = sheet.getRange(F.PREMIERE_LIGNE, F.SENS, nb, DISP_NB_COLS_LIGNE).getDisplayValues();
  const idx = bloc.findIndex(dispLigneLibre_);
  if (idx === -1) return null;

  const row = F.PREMIERE_LIGNE + idx;
  const idArtiste = String(sheet.getRange(DISP_CFG.CELL_ID_ARTISTE).getDisplayValue()).trim();
  const id = dispNouvelId_(idArtiste, bloc.map(v => String(v[F.ID - F.SENS]).trim()));
  const l = { sheet, row, id, jourShow: String(sheet.getRange(DISP_CFG.CELL_JOUR_SHOW).getDisplayValue()).trim() };

  dispEcrireLigne_(l, valeurs, dispJourForce_(valeurs, l.jourShow, partage));
  sheet.getRange(row, F.ID).setValue(id);
  // Groupe remis à zéro : une ligne réutilisée ne doit pas garder l'ancien groupe d'un run partagé.
  sheet.getRange(row, F.GROUPE).setValue(groupe || "");
  return l;
}

function dispNouvelId_(idArtiste, idsExistants) {
  let max = 0;
  const prefixe = idArtiste + "-R";
  idsExistants.forEach(id => {
    if (id.indexOf(prefixe) === 0) max = Math.max(max, parseInt(id.slice(prefixe.length), 10) || 0);
  });
  return prefixe + String(max + 1).padStart(3, "0");
}

// Donne un ID stable aux runs saisis dans les fiches qui n'en ont pas encore.
function dispAssurerIds_(ss, lignesSansId) {
  const F = DISP_CFG.FICHE;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  try {
    const parFiche = {};
    lignesSansId.forEach(l => (parFiche[l.sheet] = parFiche[l.sheet] || []).push(l));
    Object.keys(parFiche).forEach(nom => {
      const sheet = ss.getSheetByName(nom);
      const nb = F.DERNIERE_LIGNE - F.PREMIERE_LIGNE + 1;
      const idsRange = sheet.getRange(F.PREMIERE_LIGNE, F.ID, nb, 1);
      const ids = idsRange.getDisplayValues().map(v => String(v[0]).trim());
      const idArtiste = parFiche[nom][0].idArtiste;
      parFiche[nom].forEach(l => {
        const i = l.row - F.PREMIERE_LIGNE;
        if (!ids[i]) ids[i] = dispNouvelId_(idArtiste, ids);
        l.id = ids[i];
      });
      idsRange.setValues(ids.map(v => [v]));
    });
  } finally {
    lock.releaseLock();
  }
}

function dispApresEcriture_(ss, nomsFiches) {
  SpreadsheetApp.flush();
  if (typeof syncRecapRunsBatch === "function") {
    Array.from(new Set(nomsFiches)).forEach(nom => {
      const sheet = ss.getSheetByName(nom);
      if (!sheet) return;
      const values = sheet.getRange("B3:B9").getValues();
      const idArt = String(values[1][0]).trim();
      if (idArt) syncRecapRunsBatch(ss, sheet, idArt, values);
    });
  }
  PropertiesService.getScriptProperties().setProperty(DISP_PROP_DASHBOARD, "1");
  dispIncrementerVersion_();
}

function dispFeuilleJournal_(ss) {
  let sheet = ss.getSheetByName(DISP_CFG.SHEET_JOURNAL);
  if (!sheet) {
    sheet = ss.insertSheet(DISP_CFG.SHEET_JOURNAL);
    sheet.appendRow(["Date", "Utilisateur", "Fiches", "ID run", "Action", "Champ", "Avant", "Après"]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function dispJournaliser_(ss, lignes, cle, action, avant, apres) {
  const sheet = dispFeuilleJournal_(ss);
  const maintenant = new Date();
  const qui = dispUtilisateur_();
  const fiches = lignes.map(l => l.sheet.getName()).join(" + ");
  const champs = ["sens", "jour", "pu", "lieuPu", "do", "lieuDo", "pax", "statut", "runner", "commentaire"];
  const rows = [];
  if (avant) {
    const avantJour = avant.jourForce || "(auto)";
    champs.forEach(c => {
      const a = c === "jour" ? avantJour : String(avant[c] === undefined ? "" : avant[c]);
      const b = c === "jour" && apres.jourForce !== undefined ? apres.jourForce || "(auto)" : String(apres[c] === undefined ? "" : apres[c]);
      if (a !== b && !(c === "jour" && !b)) rows.push([maintenant, qui, fiches, cle, action, c, a, b]);
    });
  } else {
    rows.push([maintenant, qui, fiches, cle, action, "", "", JSON.stringify(apres)]);
  }
  if (rows.length) sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
}

// ==========================================
// PETITS OUTILS
// ==========================================

function dispSs_() {
  const id = PropertiesService.getScriptProperties().getProperty(DISP_PROP_SS);
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}

function dispVersion_() {
  return PropertiesService.getScriptProperties().getProperty(DISP_PROP_VERSION) || "0";
}

function dispIncrementerVersion_() {
  PropertiesService.getScriptProperties().setProperty(DISP_PROP_VERSION, String(Date.now()));
}

function dispUtilisateur_() {
  if (typeof API_UTILISATEUR !== "undefined" && API_UTILISATEUR) return API_UTILISATEUR;
  return Session.getActiveUser().getEmail() || "inconnu";
}

function dispNomsArtistes_(lignes) {
  return lignes.map(l => String(l.sheet.getRange(DISP_CFG.CELL_NOM).getDisplayValue()).trim() || l.sheet.getName());
}

// Les notifications (Api_Notifs.gs) sont optionnelles et ne doivent jamais faire échouer un enregistrement.
function dispNotifierSiPossible_(evt) {
  if (typeof dispNotifier_ !== "function") return;
  try {
    dispNotifier_(evt);
  } catch (err) {
    console.error("Notification : " + err.message);
  }
}

function dispEtag_(l) {
  const brut = [l.sens, l.pu, l.lieuPu, l.do, l.lieuDo, l.pax, l.statut, l.runner, l.commentaire, l.jourForce].join("|");
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, brut, Utilities.Charset.UTF_8)).slice(0, 12);
}

// "19:30:00" -> "19:30" ; un texte libre est gardé tel quel.
function dispHeureTexte_(texte) {
  const m = String(texte || "").match(/^(\d{1,2}:\d{2})(:\d{2})?$/);
  return m ? m[1] : String(texte || "").trim();
}

function dispOrdreJour_(jour) {
  const ordre = Object.keys(DISP_CFG.JOURS_FESTIVAL);
  const idx = ordre.findIndex(j => String(jour).toLowerCase().indexOf(j) !== -1);
  return idx === -1 ? 99 : idx;
}
