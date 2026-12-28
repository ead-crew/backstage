/**
 * APPLI MOBILE - PAGES DE PRÉPARATION (lot 2, 2027)
 * Actions appelées par bureau.js (Api_Serveur.gs) :
 * - artisteEnregistrer : crée ou modifie un artiste (fiche Google Sheets + documents Firestore artistes / contacts).
 * - riderSynchroniser : écrit tout de suite le rider d'un artiste (modifié dans l'appli) dans sa fiche.
 * - inventaireImporter : remplit le catalogue depuis les listes déroulantes du classeur (une fois).
 * - inventaireRenommer : renomme un produit dans le catalogue ET dans tous les riders.
 * - comptesListe / compteEnregistrer / compteNouveauCode : page admin des comptes (onglet _Comptes App).
 * Écritures Firestore par le compte de service (comme Sync_Serveur.gs). Pas de doGet ; fonctions API en « _ ».
 */

const BUR_CFG = {
  MODELES: ["_TEMPLATE ARTISTE"], // onglet modèle copié pour une nouvelle fiche (sinon la première fiche)
  // Cellules de la fiche (DISP_CFG) pour chaque champ du formulaire artiste.
  CHAMPS_FICHE: {
    nom: "CELL_NOM", stage: "CELL_STAGE", loge: "CELL_LOGE", jourShow: "CELL_JOUR_SHOW", hotel: "CELL_HOTEL",
    tel: "CELL_TEL", infosContact: "CELL_CONTACT", comLoges: "CELL_COM_LOGES", comRuns: "CELL_COM_RUNS",
    autres: "CELL_COM_AUTRES", langue: "CELL_LANGUE", vehicule: "CELL_VEHICULE", immat: "CELL_IMMAT", installation: "CELL_INSTALLATION",
    backstage: "CELL_BACKSTAGE", getIn: "CELL_GET_IN", showDebut: "CELL_SHOW", showFin: "CELL_SHOW_FIN",
    soundDebut: "CELL_SOUND", soundFin: "CELL_SOUND_FIN"
  },
  LONGUEUR_MAX: 300
};

// ---------- Outils ----------

function burTexte_(v, max) {
  return String(v === null || v === undefined ? "" : v).replace(/\r/g, "").trim().slice(0, max || BUR_CFG.LONGUEUR_MAX);
}

// Heure saisie « 9:30 » / « 0930 » -> « 09:30 ». Vide accepté. Renvoie null si invalide.
function burHeure_(v) {
  const t = burTexte_(v).replace(/h/i, ":");
  if (!t) return "";
  const m = t.match(/^(\d{1,2}):?(\d{2})$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return String(m[1]).padStart(2, "0") + ":" + m[2];
}

function burSlug_(texte) {
  return String(texte || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
}

// Documents d'une collection Firestore (au plus 500) : [{ id, champs }].
function burListerDocs_(collection) {
  const r = syncHttp_(syncBaseUrl_() + ":runQuery", "post", { structuredQuery: { from: [{ collectionId: collection }], limit: 500 } });
  if (r.code !== 200) throw new Error("Lecture de « " + collection + " » refusée (code " + r.code + ").");
  return JSON.parse(r.texte).filter(x => x.document).map(x => ({
    id: decodeURIComponent(x.document.name.split("/").pop()),
    champs: syncDecodeChamps_(x.document.fields)
  }));
}

// ---------- Artistes ----------

function burNettoyerChamps_(champs) {
  const c = champs || {};
  const res = {};
  const erreurs = [];
  Object.keys(BUR_CFG.CHAMPS_FICHE).forEach(k => {
    if (!(k in c)) return;
    if (/Debut$|Fin$|^getIn$|^installation$|^backstage$/.test(k)) {
      const h = burHeure_(c[k]);
      if (h === null) erreurs.push("Heure invalide (format 14:30) : " + k);
      else res[k] = h;
    } else if (k === "immat") {
      // « aa-123-bb(van);cc-456-dd » -> « AA-123-BB (van); CC-456-DD »
      res[k] = dispEcrireVehicules_(dispLireVehicules_(burTexte_(c[k], 1000))).slice(0, 1000);
    } else {
      res[k] = burTexte_(c[k]);
    }
  });
  if ("jourShow" in res && res.jourShow && !DISP_CFG.JOURS_FESTIVAL[burSlug_(res.jourShow)]) {
    erreurs.push("Jour du show inconnu : choisis jeudi, vendredi, samedi…");
  }
  if ("pays" in c) res.pays = burTexte_(c.pays, 60);
  return { champs: res, erreurs: erreurs };
}

function burNouvelleFiche_(ss, nom) {
  const modele = BUR_CFG.MODELES.map(n => ss.getSheetByName(n)).find(Boolean) || dispOngletsArtistes_(ss)[0];
  if (!modele) throw new Error("Aucune fiche modèle : crée l'onglet « " + BUR_CFG.MODELES[0] + " » dans le classeur.");
  let nomOnglet = nom.replace(/[\[\]*?:\\\/]/g, " ").replace(/\s+/g, " ").trim().slice(0, 90);
  if (!nomOnglet || nomOnglet.indexOf("_") === 0) nomOnglet = "Artiste " + nomOnglet;
  let final = nomOnglet;
  for (let i = 2; ss.getSheetByName(final); i++) final = nomOnglet + " " + i;
  const sheet = modele.copyTo(ss).setName(final);
  const F = DISP_CFG.FICHE;
  // Vide tout ce qui est propre à l'artiste du modèle (listes déroulantes et mises en forme restent).
  Object.keys(BUR_CFG.CHAMPS_FICHE).forEach(k => sheet.getRange(DISP_CFG[BUR_CFG.CHAMPS_FICHE[k]]).clearContent());
  sheet.getRange(DISP_CFG.CELL_ID_ARTISTE).clearContent();
  const nb = F.DERNIERE_LIGNE - F.PREMIERE_LIGNE + 1;
  sheet.getRange(F.PREMIERE_LIGNE, DISP_CFG.RIDER.CAT, nb, SYNC_SRV.COL_ID_PRODUIT).clearContent(); // produits, invitations, identifiants
  sheet.getRange(F.PREMIERE_LIGNE, F.SENS, nb, F.COMMENTAIRE - F.SENS + 1)
    .setValues(Array.from({ length: nb }, () => ["", "", "", "", "", "", DISP_CFG.STATUTS[0], DISP_CFG.RUNNER_A_ATTRIBUER, ""]));
  sheet.getRange(F.PREMIERE_LIGNE, F.ID, nb, F.JOUR_FORCE - F.ID + 1).clearContent();
  return sheet;
}

// p : { id?, champs }. Sans id : création (fiche + documents). Avec id : modification des champs envoyés.
function burArtisteEnregistrer_(p) {
  const nettoye = burNettoyerChamps_(p.champs);
  const c = nettoye.champs;
  if (nettoye.erreurs.length) return { ok: false, message: nettoye.erreurs[0] };
  return dispAvecVerrou_(() => {
    const ss = dispSs_();
    let id = importIdDoc_(p.id);
    let sheet = null;
    if (id) {
      sheet = syncFicheDeArtiste_(ss, id);
      if (!sheet) return { ok: false, message: "Fiche introuvable pour cet artiste. Resynchronise-la depuis le classeur." };
    } else {
      if (!c.nom) return { ok: false, message: "Indique le nom de l'artiste." };
      const existants = dispOngletsArtistes_(ss).map(s => importIdDoc_(syncIdArtisteFiche_(s)));
      const base = burSlug_(c.nom) || "artiste";
      id = base;
      for (let i = 2; existants.indexOf(id) !== -1; i++) id = base + "-" + i;
      sheet = burNouvelleFiche_(ss, c.nom);
      sheet.getRange(DISP_CFG.CELL_ID_ARTISTE).setValue(id);
    }
    Object.keys(BUR_CFG.CHAMPS_FICHE).forEach(k => {
      if (k in c) sheet.getRange(DISP_CFG[BUR_CFG.CHAMPS_FICHE[k]]).setValue(c[k]);
    });
    // Le nom d'une fiche existante reste celui de l'onglet : seul le contenu de B3 change.
    const lu = k => k in c ? c[k] : String(sheet.getRange(DISP_CFG[BUR_CFG.CHAMPS_FICHE[k]]).getDisplayValue()).trim();
    const plage = (a, b) => [a, b].filter(Boolean).join(" - ");
    const artiste = {};
    ["nom", "stage", "loge", "jourShow", "hotel", "langue", "vehicule", "immat", "installation", "backstage", "getIn", "autres"].forEach(k => {
      if (k in c) artiste[k] = c[k];
    });
    if ("showDebut" in c || "showFin" in c) artiste.show = plage(lu("showDebut"), lu("showFin"));
    if ("soundDebut" in c || "soundFin" in c) artiste.soundcheck = plage(lu("soundDebut"), lu("soundFin"));
    if ("comRuns" in c) artiste.comRuns = c.comRuns;
    if ("comLoges" in c) artiste.comLoges = c.comLoges;
    if ("langue" in c || "autres" in c) artiste.comAutres = [lu("langue") && "Langue : " + lu("langue"), lu("autres")].filter(Boolean).join("\n");
    if ("pays" in c) artiste.pays = c.pays;
    artiste.sheet = sheet.getName();
    const contact = {};
    ["tel", "infosContact"].forEach(k => { if (k in c) contact[k] = c[k]; });
    if ("tel" in c || "infosContact" in c) contact.contact = [lu("tel"), lu("infosContact")].filter(Boolean).join("\n");
    const ecritures = [{ chemin: "artistes/" + encodeURIComponent(id), champs: artiste }];
    if (Object.keys(contact).length || !p.id) ecritures.push({ chemin: "contacts/" + encodeURIComponent(id), champs: contact });
    if (!syncEcrireLot_(ecritures)) throw new Error("Firestore a refusé l'écriture.");
    dispIncrementerVersion_();
    try { dispApresEcriture_(ss, [sheet.getName()]); } catch (err) { console.error("Récaps artiste : " + err.message); }
    return { ok: true, id: id, sheet: sheet.getName() };
  });
}

// Listes de choix des cellules de la fiche modèle (validation de données) : scène, jour, hôtel, langue.
// Une cellule sans liste donne une liste vide (l'appli utilise alors ses propres listes).
function burListesFiche_() {
  const ss = dispSs_();
  const modele = BUR_CFG.MODELES.map(n => ss.getSheetByName(n)).find(Boolean) || dispOngletsArtistes_(ss)[0];
  const cellules = { stage: "CELL_STAGE", jourShow: "CELL_JOUR_SHOW", hotel: "CELL_HOTEL", langue: "CELL_LANGUE" };
  const listes = {};
  Object.keys(cellules).forEach(k => {
    listes[k] = [];
    try {
      const regle = modele && modele.getRange(DISP_CFG[cellules[k]]).getDataValidation();
      if (!regle) return;
      const type = regle.getCriteriaType();
      const arg = regle.getCriteriaValues()[0];
      let valeurs = [];
      if (type === SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST) valeurs = arg;
      else if (type === SpreadsheetApp.DataValidationCriteria.VALUE_IN_RANGE) valeurs = arg.getDisplayValues().map(r => r[0]);
      listes[k] = valeurs.map(v => String(v).trim()).filter((v, i, t) => v && t.indexOf(v) === i);
    } catch (err) {
      console.error("Liste « " + k + " » : " + err.message);
    }
  });
  return { ok: true, listes: listes };
}

// ---------- Riders ----------

// Écrit tout de suite le rider (marqué aSynchroniserSheet par l'appli) dans la fiche.
function burRiderSynchroniser_(idArtiste) {
  const id = importIdDoc_(idArtiste);
  if (!id) return { ok: false, message: "Artiste inconnu." };
  return dispAvecVerrou_(() => ({ ok: true, pousse: syncPousserRider_(dispSs_(), id) }));
}

// Fiche -> Firestore pour un seul artiste : sert quand le rider n'a jamais été envoyé dans l'appli (fiche antérieure à la synchro).
function burRiderImporter_(idArtiste) {
  const id = importIdDoc_(idArtiste);
  if (!id) return { ok: false, message: "Artiste inconnu." };
  return dispAvecVerrou_(() => {
    const ss = dispSs_();
    const sheet = syncFicheDeArtiste_(ss, id);
    if (!sheet) return { ok: false, message: "Fiche introuvable pour cet artiste." };
    const r = syncSurRiders_(ss, sheet.getName());
    return { ok: true, produits: r ? r.produits : 0 };
  });
}

// ---------- Inventaire ----------

function burCleProduit_(cat, nom) {
  return apiNormaliser_(cat) + "|" + apiNormaliser_(nom);
}

// Onglet _INVENTAIRE du classeur : colonne A = catégorie, colonne D = nom du produit, les autres colonnes sont libres
// (fournisseur, prix…, voir la ligne d'en-tête). Chaque produit garde toutes ses colonnes dans « valeurs » (même ordre).
const BUR_INV = { COL_CAT: 0, COL_NOM: 3 };

function burInventaireFeuille_() {
  const sheet = dispSs_().getSheetByName(CONFIG.SHEET_INVENTAIRE);
  if (!sheet || sheet.getLastRow() < 1) return { sheet: sheet, entetes: [], lignes: [] };
  const v = sheet.getDataRange().getDisplayValues();
  return {
    sheet: sheet,
    entetes: v[0].map(h => String(h).replace(/\s+/g, " ").trim()),
    lignes: v.slice(1).map((r, i) => ({ row: i + 2, valeurs: r.map(x => String(x).trim()) }))
  };
}

function burCatInventaire_(brut) {
  return logCategorie_(brut) || String(brut || "").trim().toUpperCase();
}

// Colonnes de l'inventaire (pour le formulaire de l'appli).
function burInventaireEntetes_() {
  const f = burInventaireFeuille_();
  if (!f.sheet) return { ok: false, message: "Onglet « " + CONFIG.SHEET_INVENTAIRE + " » introuvable dans le classeur." };
  return { ok: true, entetes: f.entetes };
}

// Copie l'onglet _INVENTAIRE dans Firestore (toutes les colonnes), puis ajoute les produits des listes déroulantes
// qui n'y sont pas. Un produit déjà présent est mis à jour (les réglages « archivé » et « courses » sont gardés).
function burInventaireImporter_() {
  const feuille = burInventaireFeuille_();
  const nbCol = Math.max(feuille.entetes.length, 4);
  const existants = {};
  burListerDocs_("inventaire").forEach(d => (existants[burCleProduit_(d.champs.cat, d.champs.nom)] = d));
  const vus = {};
  const ecritures = [];
  let ajoutes = 0, maj = 0;
  const ecrire = (cat, nom, valeurs) => {
    const cle = burCleProduit_(cat, nom);
    if (vus[cle]) return;
    vus[cle] = true;
    const ex = existants[cle];
    if (ex) { ecritures.push({ chemin: "inventaire/" + encodeURIComponent(ex.id), champs: { nom: nom, cat: cat, valeurs: valeurs } }); maj++; return; }
    ecritures.push({
      chemin: "inventaire/" + Utilities.getUuid().replace(/-/g, ""),
      champs: { nom: nom, cat: cat, valeurs: valeurs, archive: false, courses: false, creeLe: new Date() }
    });
    ajoutes++;
  };
  feuille.lignes.forEach(l => {
    const nom = l.valeurs[BUR_INV.COL_NOM];
    const cat = burCatInventaire_(l.valeurs[BUR_INV.COL_CAT]);
    if (nom && cat) ecrire(cat, nom, l.valeurs);
  });
  const listes = logReferentiels_(dispSs_()).produits || {};
  Object.keys(listes).forEach(cat => listes[cat].forEach(nom => {
    const valeurs = new Array(nbCol).fill("");
    valeurs[BUR_INV.COL_CAT] = cat;
    valeurs[BUR_INV.COL_NOM] = nom;
    ecrire(cat, nom, valeurs);
  }));
  for (let i = 0; i < ecritures.length; i += 200) {
    if (!syncEcrireLot_(ecritures.slice(i, i + 200))) throw new Error("Firestore a refusé l'import du catalogue.");
  }
  return { ok: true, ajoutes: ajoutes, misAJour: maj };
}

// p : { id?, valeurs[] } (une valeur par colonne de _INVENTAIRE). Écrit la ligne dans l'onglet (seules les cellules
// modifiées sont touchées : les formules des autres colonnes restent) et dans Firestore ; renomme aussi dans les riders.
function burInventaireEnregistrer_(p) {
  const brut = Array.isArray(p.valeurs) ? p.valeurs : [];
  const valeurs = brut.map(x => burTexte_(x, 200));
  const nom = (valeurs[BUR_INV.COL_NOM] || "").replace(/\s+/g, " ");
  const cat = burCatInventaire_(valeurs[BUR_INV.COL_CAT]);
  if (!nom) return { ok: false, message: "Indique le nom du produit." };
  if (!logCategorie_(cat)) return { ok: false, message: "Choisis une catégorie." };
  valeurs[BUR_INV.COL_NOM] = nom;
  valeurs[BUR_INV.COL_CAT] = cat;
  const id = importIdDoc_(p.id);
  return dispAvecVerrou_(() => {
    const feuille = burInventaireFeuille_();
    if (!feuille.sheet) return { ok: false, message: "Onglet « " + CONFIG.SHEET_INVENTAIRE + " » introuvable dans le classeur." };
    const nbCol = Math.max(feuille.entetes.length, 4);
    while (valeurs.length < nbCol) valeurs.push("");
    valeurs.length = nbCol;
    const cle = burCleProduit_(cat, nom);
    const docs = burListerDocs_("inventaire");
    if (docs.some(d => d.id !== id && burCleProduit_(d.champs.cat, d.champs.nom) === cle)) {
      return { ok: false, message: "Un produit « " + nom + " » existe déjà dans " + cat + "." };
    }
    let ancien = null;
    if (id) {
      const lu = syncLireDoc_("inventaire/" + encodeURIComponent(id));
      if (!lu) return { ok: false, message: "Produit introuvable dans l'inventaire." };
      ancien = lu.champs;
      if (ancien.nom !== nom && ancien.cat === cat) {
        const r = burInventaireRenommer_({ id: id, nom: nom });
        if (!r.ok) return r;
      }
    }
    // Ligne de l'onglet : retrouvée par l'ancien couple catégorie + nom (les lignes peuvent avoir bougé).
    const cleAncienne = ancien ? burCleProduit_(ancien.cat, ancien.nom) : "";
    const ligne = ancien ? feuille.lignes.find(l => burCleProduit_(burCatInventaire_(l.valeurs[BUR_INV.COL_CAT]), l.valeurs[BUR_INV.COL_NOM]) === cleAncienne) : null;
    if (ligne) {
      valeurs.forEach((v, c) => { if (v !== (ligne.valeurs[c] || "")) feuille.sheet.getRange(ligne.row, c + 1).setValue(v); });
    } else {
      const row = Math.max(feuille.sheet.getLastRow(), 1) + 1;
      valeurs.forEach((v, c) => { if (v !== "") feuille.sheet.getRange(row, c + 1).setValue(v); });
    }
    const champs = { nom: nom, cat: cat, valeurs: valeurs };
    let docId = id;
    if (!id) {
      docId = Utilities.getUuid().replace(/-/g, "");
      Object.assign(champs, { archive: false, courses: false, creeLe: new Date() });
    }
    if (!syncEcrireLot_([{ chemin: "inventaire/" + encodeURIComponent(docId), champs: champs }])) throw new Error("Firestore a refusé l'écriture.");
    return { ok: true, id: docId };
  });
}

// p : { id (produit du catalogue), nom (nouveau nom) }. Les riders concernés sont réécrits puis reportés dans les fiches.
function burInventaireRenommer_(p) {
  const nouveau = burTexte_(p.nom, 150).replace(/\s+/g, " ");
  const id = importIdDoc_(p.id);
  if (!id || !nouveau) return { ok: false, message: "Indique le produit et son nouveau nom." };
  const lu = syncLireDoc_("inventaire/" + encodeURIComponent(id));
  if (!lu) return { ok: false, message: "Produit introuvable dans l'inventaire." };
  const cat = lu.champs.cat;
  const ancien = lu.champs.nom;
  const cleAncien = burCleProduit_(cat, ancien);
  if (burCleProduit_(cat, nouveau) !== cleAncien && burListerDocs_("inventaire").some(d => burCleProduit_(d.champs.cat, d.champs.nom) === burCleProduit_(cat, nouveau))) {
    return { ok: false, message: "Un produit « " + nouveau + " » existe déjà dans cette catégorie." };
  }
  const maintenant = new Date();
  const ecritures = [];
  let riders = 0;
  burListerDocs_("riders").forEach(d => {
    const produits = d.champs.produits || [];
    let change = false;
    const maj = produits.map(x => {
      if (burCleProduit_(x.cat, x.produit) !== cleAncien) return x;
      change = true;
      return Object.assign({}, x, { produit: nouveau, champsMaj: Object.assign({}, x.champsMaj || {}, { produit: maintenant }) });
    });
    if (!change) return;
    riders++;
    ecritures.push({ chemin: "riders/" + encodeURIComponent(d.id), champs: { produits: maj, aSynchroniserSheet: true } });
  });
  ecritures.push({ chemin: "inventaire/" + encodeURIComponent(id), champs: { nom: nouveau } });
  for (let i = 0; i < ecritures.length; i += 200) {
    if (!syncEcrireLot_(ecritures.slice(i, i + 200))) throw new Error("Firestore a refusé le renommage.");
  }
  // Les fiches sont mises à jour par le passage toutes les 5 minutes (aSynchroniserSheet).
  return { ok: true, riders: riders };
}

// ---------- Comptes (onglet _Comptes App) ----------

function burComptesListe_() {
  API_COMPTES_CACHE = null;
  const sheet = dispSs_().getSheetByName(API_CFG.SHEET_COMPTES);
  const comptes = [];
  if (sheet && sheet.getLastRow() > 1) {
    sheet.getRange(2, 1, sheet.getLastRow() - 1, API_COL.TEL).getValues().forEach(v => {
      const nom = String(v[API_COL.NOM - 1]).trim();
      if (!nom) return;
      const d = v[API_COL.DERNIERE - 1];
      comptes.push({
        nom: nom,
        roles: apiRolesDe_(v[API_COL.ROLES - 1]),
        runner: String(v[API_COL.RUNNER - 1]).trim(),
        actif: v[API_COL.ACTIF - 1] === true || String(v[API_COL.ACTIF - 1]).toUpperCase() === "TRUE",
        aCode: !!String(v[API_COL.CODE - 1]).trim(),
        tel: String(v[API_COL.TEL - 1]).trim(),
        derniere: d instanceof Date ? d.getTime() : null
      });
    });
  }
  const runners = Object.keys(dispChargerReferentiels_(dispSs_()).runners);
  return { ok: true, comptes: comptes, runners: runners, roles: API_ROLES };
}

// p : { nom, roles[], runner, actif, ancienNom? }. Crée ou met à jour la ligne. Le code n'est jamais touché ici.
function burCompteEnregistrer_(user, p) {
  const nom = burTexte_(p.nom, 60);
  if (!nom) return { ok: false, message: "Indique le prénom du compte." };
  const roles = (Array.isArray(p.roles) ? p.roles : []).filter(r => API_ROLES.indexOf(r) !== -1);
  const runner = burTexte_(p.runner, 60);
  if (runner && !dispChargerReferentiels_(dispSs_()).runners[runner]) return { ok: false, message: "Runner inconnu : " + runner + "." };
  if (roles.indexOf("runner") !== -1 && !runner) return { ok: false, message: "Un compte runner doit être associé à un runner." };
  const actif = p.actif === true;
  const cible = apiNormaliser_(p.ancienNom || nom);
  if (apiNormaliser_(user.nom) === cible && (!actif || roles.indexOf("admin") === -1)) {
    return { ok: false, message: "Tu ne peux pas retirer ton propre rôle admin ni désactiver ton propre compte." };
  }
  return dispAvecVerrou_(() => {
    const ss = dispSs_();
    const sheet = ss.getSheetByName(API_CFG.SHEET_COMPTES) || apiInstallerComptes_(ss);
    API_COMPTES_CACHE = null;
    const existant = apiComptes_().find(c => apiNormaliser_(c.nom) === cible);
    if (!p.ancienNom && existant) return { ok: false, message: "Un compte « " + existant.nom + " » existe déjà." };
    if (p.ancienNom && apiNormaliser_(nom) !== cible && apiCompteParNom_(nom)) return { ok: false, message: "Un compte « " + nom + " » existe déjà." };
    const ligne = existant ? existant.ligne : sheet.getLastRow() + 1;
    sheet.getRange(ligne, API_COL.NOM, 1, 3).setValues([[nom, roles.join(", "), runner]]);
    sheet.getRange(ligne, API_COL.ACTIF).insertCheckboxes().setValue(actif);
    // Téléphone (colonne G « Téléphone ») : stocké en texte pour garder le 0 de début.
    const tel = burTexte_(p.tel, 30);
    if (!sheet.getRange(1, API_COL.TEL).getValue()) sheet.getRange(1, API_COL.TEL).setValue("Téléphone").setFontWeight("bold").setBackground("#d9d9d9");
    sheet.getRange(ligne, API_COL.TEL).setNumberFormat("@").setValue(tel);
    API_COMPTES_CACHE = null;
    return { ok: true };
  });
}

// Génère un nouveau code à 6 chiffres. Renvoyé une seule fois (jamais stocké en clair) pour l'envoi par WhatsApp.
function burCompteNouveauCode_(p) {
  return dispAvecVerrou_(() => {
    API_COMPTES_CACHE = null;
    const compte = apiCompteParNom_(p.nom);
    if (!compte) return { ok: false, message: "Compte introuvable." };
    // Entier 0-999999 tiré de 4 octets aléatoires : pas de biais notable pour un code à usage unique.
    const octets = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Date.now(), Utilities.Charset.UTF_8);
    const n = ((octets[0] & 255) * 16777216 + (octets[1] & 255) * 65536 + (octets[2] & 255) * 256 + (octets[3] & 255)) % 1000000;
    const code = String(n).padStart(6, "0");
    dispSs_().getSheetByName(API_CFG.SHEET_COMPTES).getRange(compte.ligne, API_COL.CODE).setValue(apiHash_(code));
    apiOublierAppareils_(compte.nom); // nouveau code : les appareils connus de l'ancien ne le restent pas
    API_COMPTES_CACHE = null;
    const tel = String(dispSs_().getSheetByName(API_CFG.SHEET_COMPTES).getRange(compte.ligne, API_COL.TEL).getValue() || "").trim();
    return { ok: true, nom: compte.nom, code: code, tel: tel };
  });
}
