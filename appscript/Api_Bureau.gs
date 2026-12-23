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
    autres: "CELL_COM_AUTRES", langue: "CELL_LANGUE", vehicule: "CELL_VEHICULE", installation: "CELL_INSTALLATION",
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
    ["nom", "stage", "loge", "jourShow", "hotel", "langue", "vehicule", "installation", "backstage", "getIn", "autres"].forEach(k => {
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

// ---------- Riders ----------

// Écrit tout de suite le rider (marqué aSynchroniserSheet par l'appli) dans la fiche.
function burRiderSynchroniser_(idArtiste) {
  const id = importIdDoc_(idArtiste);
  if (!id) return { ok: false, message: "Artiste inconnu." };
  return dispAvecVerrou_(() => ({ ok: true, pousse: syncPousserRider_(dispSs_(), id) }));
}

// ---------- Inventaire ----------

function burCleProduit_(cat, nom) {
  return apiNormaliser_(cat) + "|" + apiNormaliser_(nom);
}

// Remplit le catalogue depuis les listes déroulantes du classeur. Ne recrée pas un produit déjà présent.
function burInventaireImporter_() {
  const listes = logReferentiels_(dispSs_()).produits || {};
  const presents = {};
  burListerDocs_("inventaire").forEach(d => (presents[burCleProduit_(d.champs.cat, d.champs.nom)] = true));
  const ecritures = [];
  Object.keys(listes).forEach(cat => listes[cat].forEach(nom => {
    if (presents[burCleProduit_(cat, nom)]) return;
    presents[burCleProduit_(cat, nom)] = true;
    ecritures.push({ chemin: "inventaire/" + Utilities.getUuid().replace(/-/g, ""), champs: { nom: nom, cat: cat, archive: false, courses: false, creeLe: new Date() } });
  }));
  for (let i = 0; i < ecritures.length; i += 200) {
    if (!syncEcrireLot_(ecritures.slice(i, i + 200))) throw new Error("Firestore a refusé l'import du catalogue.");
  }
  return { ok: true, ajoutes: ecritures.length };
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
    sheet.getRange(2, 1, sheet.getLastRow() - 1, API_COL.DERNIERE).getValues().forEach(v => {
      const nom = String(v[API_COL.NOM - 1]).trim();
      if (!nom) return;
      const d = v[API_COL.DERNIERE - 1];
      comptes.push({
        nom: nom,
        roles: apiRolesDe_(v[API_COL.ROLES - 1]),
        runner: String(v[API_COL.RUNNER - 1]).trim(),
        actif: v[API_COL.ACTIF - 1] === true || String(v[API_COL.ACTIF - 1]).toUpperCase() === "TRUE",
        aCode: !!String(v[API_COL.CODE - 1]).trim(),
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
    API_COMPTES_CACHE = null;
    return { ok: true, nom: compte.nom, code: code };
  });
}
