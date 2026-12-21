/**
 * LOGES - RIDERS ARTISTES
 * Bloc PRODUITS des fiches (A:D) + case « préparé » (E), invitations (F:I), infos hôtels et contacts crew
 * (classeur BASE DE DONNÉES), photos du dossier AppSheet. Écritures sous verrou, puis mise à jour de
 * _Recap Produits (immédiate) et de _Recap Hotel / _Bon de Commande Produits (sous 1 min) avec les fonctions 2026.
 */

const LOG_PROP_BDD = "DISP_BDD_ID";
const LOG_PROP_PHOTOS = "DISP_PHOTOS_DOSSIER_ID";

// ==========================================
// LECTURE
// ==========================================

// data = valeurs affichées A1:X67 d'une fiche (déjà lues par dispLireFiches_)
function logLireBlocs_(data) {
  const F = DISP_CFG.FICHE;
  const R = DISP_CFG.RIDER;
  const rider = [];
  const invitations = [];
  for (let row = F.PREMIERE_LIGNE; row <= F.DERNIERE_LIGNE; row++) {
    const v = data[row - 1] || [];
    const g = c => String(v[c - 1] === undefined ? "" : v[c - 1]).trim();
    if (g(R.PRODUIT)) {
      const p = { ligne: row, cat: logCategorie_(g(R.CAT)) || g(R.CAT).toUpperCase(), produit: g(R.PRODUIT),
        qte: g(R.QTE), com: g(R.COM), fait: logEstCoche_(g(R.FAIT)),
        jour: R.REPAS_JOUR ? g(R.REPAS_JOUR) : "", heure: R.REPAS_HEURE ? dispHeureTexte_(g(R.REPAS_HEURE)) : "" };
      p.etag = logEtag_(p);
      rider.push(p);
    }
    if (g(R.INV_NOM) || g(R.INV_PRENOM)) {
      invitations.push({ type: g(R.INV_TYPE), nom: g(R.INV_NOM), prenom: g(R.INV_PRENOM), com: g(R.INV_COM) });
    }
  }
  return { rider, invitations };
}

// Listes de produits par catégorie, infos hôtels et contacts crew. Ne fait jamais échouer le chargement du dispatch.
function logReferentiels_(ss) {
  const refs = { categories: DISP_CFG.CATEGORIES_RIDER, produits: {}, hotels: {}, crew: [] };
  try {
    const menus = ss.getSheetByName(DISP_CFG.SHEET_MENUS);
    if (menus && menus.getLastRow() > 1) {
      const v = menus.getRange(2, 1, menus.getLastRow() - 1, Math.max(menus.getLastColumn(), 17)).getDisplayValues();
      Object.keys(DISP_CFG.MENUS_PAR_CATEGORIE).forEach(cat => {
        const c = DISP_CFG.MENUS_PAR_CATEGORIE[cat] - 1;
        refs.produits[cat] = v.map(r => String(r[c] || "").trim()).filter(Boolean);
      });
    }
    Object.assign(refs, logBdd_(ss));
  } catch (err) {
    console.error("Référentiels loges : " + err.message);
  }
  return refs;
}

// Le classeur BASE DE DONNÉES est relu au plus toutes les 10 min (il ne fait pas changer la version des données).
function logBdd_(ss) {
  const cache = CacheService.getScriptCache();
  const enCache = cache.get("log_bdd");
  if (enCache) return JSON.parse(enCache);

  const id = PropertiesService.getScriptProperties().getProperty(LOG_PROP_BDD);
  const bdd = id ? SpreadsheetApp.openById(id) : ss;
  const res = { hotels: {}, crew: [] };

  const hotels = bdd.getSheetByName(DISP_CFG.SHEET_HOTELS);
  if (hotels && hotels.getLastRow() > 1) {
    const v = hotels.getDataRange().getDisplayValues();
    const entetes = v[0].map(h => String(h).replace(/\s+/g, " ").trim());
    v.slice(1).forEach(r => {
      const nom = String(r[0]).trim();
      if (!nom) return;
      const champs = [];
      for (let j = 1; j < entetes.length; j++) {
        const val = dispHeureTexte_(r[j]);
        if (entetes[j] && val && !/^(todo|xxx|#error!?)$/i.test(val)) champs.push([entetes[j], val]);
      }
      res.hotels[nom] = champs;
    });
  }

  const crew = bdd.getSheetByName(DISP_CFG.SHEET_CREW);
  if (crew && crew.getLastRow() > 1) {
    crew.getRange(2, 1, crew.getLastRow() - 1, 5).getDisplayValues().forEach(([equipe, poste, nom, prenom, tel]) => {
      const qui = [String(prenom).trim(), String(nom).trim()].filter(Boolean).join(" ");
      if (qui || String(tel).trim()) {
        res.crew.push({ equipe: String(equipe).trim(), poste: String(poste).trim(), nom: qui, tel: String(tel).trim() });
      }
    });
  }

  const json = JSON.stringify(res);
  if (json.length < 90000) cache.put("log_bdd", json, 600);
  return res;
}

// ==========================================
// ÉCRITURES (comptes loges et dispatch)
// ==========================================

// req : { sheet, ligne, etag, fait }
function logCocher_(req) {
  return dispAvecVerrou_(() => {
    const ss = dispSs_();
    const p = logLocaliserProduit_(ss, req);
    if (p.erreur) return p.erreur;
    p.sheet.getRange(p.ligne, DISP_CFG.RIDER.FAIT).setValue(!!req.fait);
    logJournal_(ss, p.sheet, p.ligne, req.fait ? "produit préparé" : "produit décoché", p.avant.produit, "");
    dispIncrementerVersion_();
    return { ok: true };
  });
}

// req : { sheet, ligne (vide = nouveau produit), etag, champs: { cat, produit, qte, com } }
function logEnregistrerProduit_(req) {
  return dispAvecVerrou_(() => {
    const ss = dispSs_();
    const c = logValiderProduit_(req.champs || {});
    if (c.erreur) return { ok: false, message: c.erreur };

    let sheet, ligne, avant = null;
    if (req.ligne) {
      const p = logLocaliserProduit_(ss, req);
      if (p.erreur) return p.erreur;
      sheet = p.sheet;
      ligne = p.ligne;
      avant = p.avant;
    } else {
      sheet = ss.getSheetByName(req.sheet);
      if (!sheet) return { ok: false, message: "Fiche introuvable : " + req.sheet };
      ligne = logLigneLibre_(sheet);
      if (!ligne) return { ok: false, message: "Plus de ligne libre dans le bloc PRODUITS de " + req.sheet + " (lignes 17 à 67)." };
    }

    const R = DISP_CFG.RIDER;
    sheet.getRange(ligne, R.CAT, 1, 4).setValues([[c.cat, c.produit, c.qte, c.com]]);
    if (!avant || avant.cat !== c.cat) logMajListeProduits_(sheet, ligne, c.cat);
    const memeArticle = avant && avant.produit === c.produit && String(avant.qte) === String(c.qte);
    if (!memeArticle) sheet.getRange(ligne, R.FAIT).setValue(false);

    logJournal_(ss, sheet, ligne, avant ? "produit modifié" : "produit ajouté",
      avant ? [avant.cat, avant.produit, avant.qte, avant.com].join(" | ") : "", [c.cat, c.produit, c.qte, c.com].join(" | "));
    logApresProduits_(ss, sheet);
    return { ok: true, ligne };
  });
}

// req : { sheet, ligne, etag }
function logSupprimerProduit_(req) {
  return dispAvecVerrou_(() => {
    const ss = dispSs_();
    const p = logLocaliserProduit_(ss, req);
    if (p.erreur) return p.erreur;
    p.sheet.getRange(p.ligne, DISP_CFG.RIDER.CAT, 1, DISP_CFG.RIDER.FAIT).clearContent();
    logMajListeProduits_(p.sheet, p.ligne, "");
    logJournal_(ss, p.sheet, p.ligne, "produit supprimé", [p.avant.cat, p.avant.produit, p.avant.qte, p.avant.com].join(" | "), "");
    logApresProduits_(ss, p.sheet);
    return { ok: true };
  });
}

// ==========================================
// PHOTOS (dossier d'images AppSheet sur le Drive)
// ==========================================

// req : { idArtiste } -> { ok, image: "data:image/jpeg;base64,..." }
function logPhoto_(req) {
  const id = String(req.idArtiste || "").trim();
  if (!/^[\w-]{1,20}$/.test(id)) return { ok: false, message: "Artiste invalide." };
  const cache = CacheService.getScriptCache();
  const enCache = cache.get("photo_" + id);
  if (enCache === "-") return { ok: false };
  if (enCache) return { ok: true, image: enCache };

  let image = "";
  try {
    image = logChargerPhoto_(id);
  } catch (err) {
    console.error("Photo " + id + " : " + err.message);
  }
  if (!image) {
    cache.put("photo_" + id, "-", 3600);
    return { ok: false };
  }
  if (image.length < 95000) cache.put("photo_" + id, image, 21600);
  return { ok: true, image };
}

function logChargerPhoto_(id) {
  let nomFichier = id + ".jpg";
  const liste = dispSs_().getSheetByName(DISP_CFG.SHEET_LISTE_ARTISTES);
  if (liste && liste.getLastRow() > 1) {
    const r = liste.getRange(2, 1, liste.getLastRow() - 1, 6).getDisplayValues().find(x => String(x[0]).trim() === id);
    if (r && String(r[5]).trim()) nomFichier = String(r[5]).split("/").pop().trim();
  }
  const dossier = logDossierPhotos_();
  if (!dossier) return "";
  const fichiers = dossier.getFilesByName(nomFichier);
  if (!fichiers.hasNext()) return "";
  const fichier = fichiers.next();

  // Miniature 400 px fournie par Drive (quelques dizaines de Ko) plutôt que la photo d'origine.
  let blob = null;
  const auth = { headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() }, muteHttpExceptions: true };
  const meta = UrlFetchApp.fetch("https://www.googleapis.com/drive/v3/files/" + fichier.getId() + "?fields=thumbnailLink", auth);
  const lien = meta.getResponseCode() === 200 ? JSON.parse(meta.getContentText()).thumbnailLink : "";
  if (lien) {
    const rep = UrlFetchApp.fetch(lien.replace(/=s\d+$/, "=s400"), auth);
    if (rep.getResponseCode() === 200) blob = rep.getBlob();
  }
  if (!blob && fichier.getSize() < 70000) blob = fichier.getBlob();
  if (!blob) blob = fichier.getThumbnail();
  if (!blob) return "";
  const type = /^image\//.test(blob.getContentType() || "") ? blob.getContentType() : "image/jpeg";
  return "data:" + type + ";base64," + Utilities.base64Encode(blob.getBytes());
}

function logDossierPhotos_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(LOG_PROP_PHOTOS);
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (err) { props.deleteProperty(LOG_PROP_PHOTOS); }
  }
  const dossiers = DriveApp.getFoldersByName(DISP_CFG.PHOTOS_DOSSIER);
  if (!dossiers.hasNext()) return null;
  const dossier = dossiers.next();
  props.setProperty(LOG_PROP_PHOTOS, dossier.getId());
  return dossier;
}

// ==========================================
// MENU : relier le classeur BASE DE DONNÉES
// ==========================================

function logRelierBdd() {
  const ui = SpreadsheetApp.getUi();
  const rep = ui.prompt("Base de données (hôtels, contacts crew)",
    "Colle le lien du classeur BASE DE DONNÉES (celui qui contient « Infos Hotels » et « Contacts_Crew ») :", ui.ButtonSet.OK_CANCEL);
  if (rep.getSelectedButton() !== ui.Button.OK) return;
  const m = rep.getResponseText().match(/\/d\/([\w-]{20,})/) || rep.getResponseText().trim().match(/^([\w-]{20,})$/);
  if (!m) { ui.alert("Lien non reconnu."); return; }
  try {
    const bdd = SpreadsheetApp.openById(m[1]);
    const manque = [DISP_CFG.SHEET_HOTELS, DISP_CFG.SHEET_CREW].filter(n => !bdd.getSheetByName(n));
    PropertiesService.getScriptProperties().setProperty(LOG_PROP_BDD, m[1]);
    CacheService.getScriptCache().remove("log_bdd");
    dispIncrementerVersion_();
    ui.alert("Classeur relié : " + bdd.getName() + (manque.length ? "\n\n⚠️ Onglets introuvables : " + manque.join(", ") : ""));
  } catch (err) {
    ui.alert("Impossible d'ouvrir ce classeur : " + err.message);
  }
}

// ==========================================
// OUTILS
// ==========================================

function logEtag_(p) {
  const brut = [p.cat, p.produit, p.qte, p.com].join("|");
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, brut, Utilities.Charset.UTF_8)).slice(0, 10);
}

function logEstCoche_(v) {
  return /^(true|vrai|oui|x|1|✓|✔|✅)$/i.test(String(v).trim());
}

// "materiel", "Matériel " -> "MATÉRIEL" ; catégorie inconnue -> ""
function logCategorie_(cat) {
  const norm = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();
  const n = norm(cat);
  if (!n) return "";
  return DISP_CFG.CATEGORIES_RIDER.find(c => norm(c) === n || norm(c) + "S" === n) || "";
}

function logValiderProduit_(c) {
  const cat = logCategorie_(c.cat);
  if (!cat) return { erreur: "Catégorie inconnue." };
  const produit = String(c.produit || "").replace(/\s+/g, " ").trim();
  if (!produit) return { erreur: "Indique le produit." };
  if (produit.length > 150) return { erreur: "Nom de produit trop long." };
  const brut = String(c.qte === undefined || c.qte === null ? "" : c.qte).replace(",", ".").trim();
  const qte = brut === "" ? "" : Number(brut);
  if (qte !== "" && !(qte >= 0)) return { erreur: "Quantité invalide." };
  return { cat, produit, qte, com: String(c.com || "").trim().slice(0, 300) };
}

// Retrouve la ligne d'un produit : à sa place, ou ailleurs dans le bloc si la fiche a été triée depuis le chargement.
function logLocaliserProduit_(ss, req) {
  const F = DISP_CFG.FICHE;
  const R = DISP_CFG.RIDER;
  const sheet = ss.getSheetByName(req.sheet);
  if (!sheet) return { erreur: { ok: false, message: "Fiche introuvable : " + req.sheet } };
  const nb = F.DERNIERE_LIGNE - F.PREMIERE_LIGNE + 1;
  const bloc = sheet.getRange(F.PREMIERE_LIGNE, R.CAT, nb, R.FAIT).getDisplayValues().map((v, i) => ({
    ligne: F.PREMIERE_LIGNE + i, cat: logCategorie_(v[0]) || String(v[0]).trim().toUpperCase(), produit: String(v[1]).trim(),
    qte: String(v[2]).trim(), com: String(v[3]).trim()
  }));
  const ok = p => p.produit && logEtag_(p) === req.etag;
  let trouve = bloc.find(p => p.ligne === Number(req.ligne) && ok(p));
  if (!trouve) {
    const ailleurs = bloc.filter(ok);
    if (ailleurs.length === 1) trouve = ailleurs[0];
  }
  if (!trouve) {
    return { erreur: { ok: false, conflit: true, message: "Ce produit vient d'être modifié dans la fiche. Les valeurs à jour sont affichées." } };
  }
  return { sheet, ligne: trouve.ligne, avant: trouve };
}

function logLigneLibre_(sheet) {
  const F = DISP_CFG.FICHE;
  const R = DISP_CFG.RIDER;
  const bloc = sheet.getRange(F.PREMIERE_LIGNE, R.CAT, F.DERNIERE_LIGNE - F.PREMIERE_LIGNE + 1, R.COM).getDisplayValues();
  const idx = bloc.findIndex(v => v.every(x => String(x).trim() === ""));
  return idx === -1 ? 0 : F.PREMIERE_LIGNE + idx;
}

// Même liste déroulante en colonne B que quand on choisit la catégorie à la main (onEdit 2026).
function logMajListeProduits_(sheet, ligne, cat) {
  if (typeof updateDropdown !== "function") return;
  try {
    updateDropdown(sheet.getRange(ligne, DISP_CFG.RIDER.CAT), cat);
  } catch (err) {
    console.error("Liste produits : " + err.message);
  }
}

function logApresProduits_(ss, sheet) {
  SpreadsheetApp.flush();
  if (typeof syncRecapProduitsBatch === "function") {
    const values = sheet.getRange("B3:B9").getValues();
    const idArt = String(values[1][0]).trim();
    if (idArt) {
      syncRecapProduitsBatch(ss, sheet, idArt, values);
      if (typeof syncChambresBatch === "function") syncChambresBatch(ss, sheet, idArt, values);
    }
  }
  PropertiesService.getScriptProperties().setProperty(DISP_PROP_PRODUITS, "1");
  dispIncrementerVersion_();
}

function logJournal_(ss, sheet, ligne, action, avant, apres) {
  dispFeuilleJournal_(ss).appendRow([new Date(), dispUtilisateur_(), sheet.getName(), "Produit L" + ligne, action, "", avant, apres]);
}
