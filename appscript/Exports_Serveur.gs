/**
 * EXPORTS
 * - Immatriculations (fiches + _Runners) et repas par jour : Google Doc daté + PDF dans le dossier « Exports »
 *   à côté du classeur, depuis le menu 🚐 Dispatch ou l'appli (loges, dispatch).
 * - Texte des runs d'un artiste (FR / EN) à copier-coller dans un mail.
 */

const EXP_PROP_DOSSIER = "EXP_DOSSIER_ID";
const EXP_ALERTE_ALIMENTAIRE = /allerg|sans porc|v[ée]g[ée]|vegan|halal|casher|kasher|gluten|lactose|sans sel/i;
const EXP_JOURS = {
  fr: ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"],
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
};
const EXP_MOIS = {
  fr: ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
};

// ==========================================
// IMMATRICULATIONS
// ==========================================

// Une page par jour du festival : véhicules des artistes qui jouent ce jour-là (cellule L11 de la fiche)
// + véhicules des runners (tous les jours). Sans plaque d'artiste, les pages ne contiennent que les runners.
function expImmatriculations_() {
  const d = expDonnees_();
  const vehiculesRunners = d.runners.filter(r => r.plaque)
    .map(r => [r.plaque, r.modele, "Runner " + DISP_CFG.NOM_FESTIVAL]);
  const pages = Object.keys(DISP_CFG.JOURS_FESTIVAL).map(cle => {
    const lignes = [];
    d.artistes.forEach(a => (a.vehicules || []).forEach(v => {
      if (expCleJour_(a.jourShow) === cle) lignes.push([v.plaque, v.modele, a.nom]);
    }));
    return { cle, artistes: lignes.length, lignes: lignes.concat(vehiculesRunners).sort((x, y) => expPlaque_(x[0]).localeCompare(expPlaque_(y[0]))) };
  }).filter(p => p.artistes || vehiculesRunners.length);
  if (!pages.length) return { ok: false, message: "Aucune immatriculation (cellule L11 des fiches, ni plaque dans _Runners)." };

  return expCreerDoc_("Immatriculations " + DISP_CFG.NOM_FESTIVAL, corps => {
    pages.forEach((p, i) => {
      if (i) corps.appendPageBreak();
      expTitre_(corps, i, "Véhicules autorisés · " + expDateLongue_(p.cle, "fr"));
      expSousTitre_(corps, DISP_CFG.NOM_FESTIVAL + " · " + p.lignes.length + " véhicule(s) · liste du " + expMaintenant_());
      const table = expTable_(corps, ["Plaque", "Type / commentaire", "Artiste / équipe"], p.lignes, [120, 200, 180]);
      for (let r = 1; r < table.getNumRows(); r++) table.getCell(r, 0).editAsText().setBold(true).setFontSize(13);
    });
  });
}

function expPlaque_(p) {
  return String(p || "").replace(/[^A-Z0-9]/gi, "").toUpperCase();
}

// ==========================================
// REPAS
// ==========================================

// Une page par jour : chaque artiste avec ses lignes REPAS, son heure d'arrivée sur site, son show et ses régimes / allergies.
function expRepas_() {
  const d = expDonnees_();
  const avecHeure = !!DISP_CFG.RIDER.REPAS_HEURE;
  const parJour = {};
  d.artistes.forEach(a => {
    a.rider.filter(p => p.cat === "REPAS").forEach(p => {
      const cle = expCleJour_(p.jour) || expCleJour_(a.jourShow) || "?";
      const jour = parJour[cle] = parJour[cle] || {};
      (jour[a.sheet] = jour[a.sheet] || { a, repas: [] }).repas.push(p);
    });
  });
  const cles = Object.keys(DISP_CFG.JOURS_FESTIVAL).concat(["?"]).filter(c => parJour[c]);
  if (!cles.length) return { ok: false, message: "Aucune ligne REPAS dans les fiches." };

  return expCreerDoc_("Repas artistes " + DISP_CFG.NOM_FESTIVAL, corps => {
    cles.forEach((cle, i) => {
      const blocs = Object.keys(parJour[cle]).map(s => {
        const b = parJour[cle][s];
        b.arrivee = expArriveeSurSite_(d, b.a, cle);
        b.repas.sort((x, y) => expMinutes_(x.heure) - expMinutes_(y.heure));
        b.ordre = Math.min(expMinutes_(b.repas[0].heure), expMinutes_(b.arrivee), expMinutes_(b.a.show));
        return b;
      }).sort((x, y) => x.ordre - y.ordre || x.a.nom.localeCompare(y.a.nom));
      const nbRepas = blocs.reduce((n, b) => n + b.repas.length, 0);

      if (i) corps.appendPageBreak();
      expTitre_(corps, i, "Repas · " + (cle === "?" ? "jour non renseigné" : expDateLongue_(cle, "fr")));
      expSousTitre_(corps, DISP_CFG.NOM_FESTIVAL + " · " + blocs.length + " artiste(s) · " + nbRepas + " ligne(s) · liste du " + expMaintenant_());
      blocs.forEach(b => {
        corps.appendParagraph(b.a.nom).setHeading(DocumentApp.ParagraphHeading.HEADING2);
        const infos = [b.a.stage, b.a.loge && "Loge " + b.a.loge, b.arrivee && "Arrivée sur site " + b.arrivee, b.a.show && "Show " + b.a.show];
        corps.appendParagraph(infos.filter(Boolean).join(" · ")).editAsText().setFontSize(10).setForegroundColor("#555555");
        const regime = [b.a.comLoges, EXP_ALERTE_ALIMENTAIRE.test(b.a.autres) ? b.a.autres : ""].filter(Boolean).join("\n");
        if (regime) corps.appendParagraph("⚠️ " + regime).editAsText().setBold(true).setForegroundColor("#b3261e");
        const entetes = (avecHeure ? ["Heure"] : []).concat(["Plat", "Qté", "Commentaire"]);
        const lignes = b.repas.map(p => (avecHeure ? [p.heure] : []).concat([p.produit, p.qte, p.com]));
        expTable_(corps, entetes, lignes, (avecHeure ? [60] : []).concat([200, 45, 210]));
      });
    });
  });
}

// Heure de dépose au festival du premier run de ce jour (sinon heure de pick-up).
function expArriveeSurSite_(d, a, cle) {
  const run = d.runs
    .filter(r => r.lieuDo === DISP_CFG.LIEU_FESTIVAL && r.jour === cle && r.statut !== DISP_CFG.STATUT_ANNULE &&
      r.artistes.some(x => x.sheet === a.sheet))
    .sort((x, y) => (x.debutMs || 9e15) - (y.debutMs || 9e15))[0];
  return run ? run.do || run.pu : "";
}

// ==========================================
// BON DE COMMANDE (produits des riders, par fournisseur)
// ==========================================

// req : { format: "doc" | "sheet", resume, groupes: [{ fournisseur, lignes: [[catégorie, produit, quantité], ...] }] }
// Les groupes sont calculés par l'appli (page Bon de commande, bureau.js) d'après les riders et l'inventaire dans Firestore :
// le serveur ne fait que mettre en page, après avoir borné et nettoyé ce qu'il reçoit.
function expCommande_(req) {
  const texte = (v, max) => String(v === undefined || v === null ? "" : v).slice(0, max);
  // Colonnes : Catégorie, Produit, éventuelles colonnes de l'inventaire, Quantité (la dernière). Au plus 10 colonnes.
  let entetes = (Array.isArray(req.entetes) ? req.entetes : []).slice(0, 10).map(h => texte(h, 40));
  if (entetes.length < 3) entetes = ["Catégorie", "Produit", "Quantité"];
  const n = entetes.length;
  const groupes = (Array.isArray(req.groupes) ? req.groupes : []).slice(0, 60).map(g => ({
    fournisseur: texte(g && g.fournisseur, 80) || "Sans fournisseur",
    lignes: (g && Array.isArray(g.lignes) ? g.lignes : []).slice(0, 1000).map(l => {
      const ligne = [];
      for (let i = 0; i < n; i++) ligne.push(texte(l && l[i], i === 1 ? 120 : 60));
      return ligne;
    })
  })).filter(g => g.lignes.length);
  if (!groupes.length) return { ok: false, message: "Aucun produit à exporter." };
  const resume = texte(req.resume, 300);
  return req.format === "sheet" ? expCommandeSheet_(groupes, resume, entetes) : expCommandeDoc_(groupes, resume, entetes);
}

function expCommandeDoc_(groupes, resume, entetes) {
  // Largeurs en points : le produit prend la place, la quantité reste étroite (page A4, environ 500 pt utiles).
  const n = entetes.length;
  const reste = 500 - 90 - 90;
  const autres = Math.max(1, n - 3);
  const largeurs = [90, Math.max(120, reste - autres * 70)].concat(new Array(autres).fill(Math.min(90, Math.floor(reste / (autres + 1)))), [70]).slice(0, n);
  return expCreerDoc_("Bon de commande " + DISP_CFG.NOM_FESTIVAL, corps => {
    groupes.forEach((g, i) => {
      if (i) corps.appendPageBreak();
      expTitre_(corps, i, "Bon de commande · " + g.fournisseur);
      expSousTitre_(corps, DISP_CFG.NOM_FESTIVAL + " · " + g.lignes.length + " produit(s) · " + resume + " · édité le " + expMaintenant_());
      const table = expTable_(corps, entetes, g.lignes, largeurs);
      for (let r = 1; r < table.getNumRows(); r++) table.getCell(r, n - 1).editAsText().setBold(true);
    });
  });
}

// Un onglet « Tout » (avec le fournisseur en première colonne) puis un onglet par fournisseur.
function expCommandeSheet_(groupes, resume, entetes) {
  const complet = "Bon de commande " + DISP_CFG.NOM_FESTIVAL + " " + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd HH'h'mm");
  const classeur = SpreadsheetApp.create(complet);
  const ecrire = (feuille, entetes, lignes) => {
    feuille.getRange(1, 1, 1, entetes.length).setValues([entetes]).setFontWeight("bold").setBackground("#e0e0e0");
    if (lignes.length) feuille.getRange(2, 1, lignes.length, entetes.length).setValues(lignes);
    feuille.setFrozenRows(1);
    feuille.autoResizeColumns(1, entetes.length);
  };
  const tout = classeur.getSheets()[0].setName("Tout");
  const lignesTout = [];
  groupes.forEach(g => g.lignes.forEach(l => lignesTout.push([g.fournisseur].concat(l))));
  ecrire(tout, ["Fournisseur"].concat(entetes), lignesTout);
  tout.getRange(lignesTout.length + 3, 1).setValue(resume).setFontColor("#777777");
  const pris = { Tout: true };
  groupes.forEach((g, i) => {
    // Nom d'onglet : sans caractères interdits, 90 caractères au plus, unique.
    let nom = g.fournisseur.replace(/[\[\]:*?\/\\]/g, " ").trim().slice(0, 90) || "Fournisseur " + (i + 1);
    while (pris[nom]) nom = nom.slice(0, 85) + " (" + (i + 1) + ")";
    pris[nom] = true;
    ecrire(classeur.insertSheet(nom), entetes, g.lignes);
  });
  SpreadsheetApp.flush();
  DriveApp.getFileById(classeur.getId()).moveTo(expDossier_());
  return { ok: true, nom: complet, sheet: classeur.getUrl() };
}

// ==========================================
// TEXTE DES RUNS D'UN ARTISTE
// ==========================================

// req : { sheet, langue: "fr" | "en" }
function expTexteRuns_(req) {
  const d = expDonnees_();
  const a = d.artistes.find(x => x.sheet === req.sheet);
  if (!a) return { ok: false, message: "Fiche introuvable : " + req.sheet };
  const en = req.langue === "en";
  const T = en
    ? { titre: "Transport schedule", aucun: "No transfer planned yet.", runner: "Driver", aConfirmer: "to be confirmed",
      vers: "arrival around", heure: "time to be confirmed", contact: "Transport coordinator" }
    : { titre: "Runs prévus", aucun: "Aucun run prévu pour l'instant.", runner: "Runner", aConfirmer: "à confirmer",
      vers: "arrivée vers", heure: "heure à confirmer", contact: "Responsable runs" };
  const pax = n => (en ? n + (Number(n) > 1 ? " people" : " person") : n + " pers.");
  const deuxPoints = en ? ": " : " : ";

  const runs = d.runs.filter(r => r.statut !== DISP_CFG.STATUT_ANNULE && r.artistes.some(x => x.sheet === a.sheet))
    .sort((x, y) => (x.debutMs || 9e15) - (y.debutMs || 9e15) || String(x.pu).localeCompare(String(y.pu)));
  const lignes = [T.titre + " – " + a.nom + " (" + DISP_CFG.NOM_FESTIVAL + ")", ""];
  let jourCourant = null;
  runs.forEach(r => {
    if (r.jour !== jourCourant) {
      if (jourCourant !== null) lignes.push("");
      jourCourant = r.jour;
      lignes.push(r.jour ? expMajuscule_(expDateLongue_(r.jour, en ? "en" : "fr")) : "?");
    }
    const runner = d.runners.find(x => x.nom === r.runner);
    const vide = !r.runner || r.runner === DISP_CFG.RUNNER_A_ATTRIBUER;
    const chauffeur = vide ? T.aConfirmer : r.runner + (runner && runner.tel ? " – " + expTelWhatsapp_(runner.tel) : "");
    lignes.push("• " + (r.pu || T.heure) + " – " + expLieu_(r.lieuPu) + " → " + expLieu_(r.lieuDo) + (r.do ? " (" + T.vers + " " + r.do + ")" : ""));
    lignes.push("   " + [r.pax && pax(r.pax), T.runner + deuxPoints + chauffeur].filter(Boolean).join(" · "));
  });
  if (!runs.length) lignes.push(T.aucun);

  const resp = expResponsableRuns_(d);
  if (resp) lignes.push("", T.contact + deuxPoints + resp.nom + (resp.tel ? " – " + expTelWhatsapp_(resp.tel) : ""));
  return { ok: true, texte: lignes.join("\n"), artiste: a.nom };
}

// « 06 12 34 56 78 » -> « +33 6 12 34 56 78 (WhatsApp) » : utilisable depuis l'étranger.
function expTelWhatsapp_(tel) {
  const brut = String(tel || "").trim();
  const chiffres = brut.replace(/[^\d+]/g, "");
  const fr = chiffres.match(/^(?:0|\+33|0033)([1-9])(\d{2})(\d{2})(\d{2})(\d{2})$/);
  return (fr ? "+33 " + fr.slice(1).join(" ") : brut.replace(/^00/, "+")) + " (WhatsApp)";
}

function expLieu_(lieu) {
  if (lieu === DISP_CFG.LIEU_FESTIVAL) return "Festival";
  return String(lieu || "?").replace(/^[^\p{L}\p{N}]+/u, "").replace(/\bEAD\b/gi, "Festival").trim();
}

function expResponsableRuns_(d) {
  const crew = (d.loges && d.loges.crew) || [];
  const runs = crew.filter(c => /run/i.test(c.equipe));
  return runs.find(c => /resp/i.test(c.poste)) || runs[0] || null;
}

// ==========================================
// MENU DU CLASSEUR
// ==========================================

function expImmatriculationsMenu() {
  expAfficherResultat_(expImmatriculations_());
}

function expRepasMenu() {
  expAfficherResultat_(expRepas_());
}

function expAfficherResultat_(res) {
  const ui = SpreadsheetApp.getUi();
  if (!res.ok) { ui.alert(res.message); return; }
  const lien = (url, texte) => '<p style="font-family:sans-serif"><a href="' + url + '" target="_blank">' + texte + "</a></p>";
  const html = HtmlService.createHtmlOutput('<p style="font-family:sans-serif">' + res.nom + "</p>" +
    lien(res.pdf, "📄 Ouvrir le PDF (à imprimer)") + lien(res.doc, "✏️ Ouvrir le Google Doc")).setWidth(460).setHeight(170);
  ui.showModalDialog(html, "Export prêt");
}

// ==========================================
// OUTILS
// ==========================================

function expDonnees_() {
  return typeof apiDonneesCompletes_ === "function" ? apiDonneesCompletes_() : dispGetData_();
}

// Dossier « Exports » à côté du classeur (créé au premier export, puis retrouvé par son ID).
// Les exports contiennent des données personnelles (contacts, allergies, plaques) : les fichiers du dossier sont mis à la
// corbeille au-delà de EXP_CONSERVATION_JOURS (propriété du script EXP_CONSERVATION_JOURS pour changer). Le ménage se fait
// au plus une fois par jour, à l'occasion d'un export ; « exportsPurgerAnciens » le lance à la main depuis l'éditeur.
const EXP_CONSERVATION_JOURS = 30;
const EXP_PROP_PURGE = "EXP_DERNIERE_PURGE";

function expPurgerSiBesoin_(dossier) {
  const props = PropertiesService.getScriptProperties();
  if (Date.now() - (Number(props.getProperty(EXP_PROP_PURGE)) || 0) < 86400000) return;
  props.setProperty(EXP_PROP_PURGE, String(Date.now()));
  try {
    expPurger_(dossier);
  } catch (err) {
    console.error("Purge des exports : " + err.message);
  }
}

function expPurger_(dossier) {
  const jours = Number(PropertiesService.getScriptProperties().getProperty("EXP_CONSERVATION_JOURS")) || EXP_CONSERVATION_JOURS;
  const limite = Date.now() - jours * 86400000;
  const fichiers = dossier.getFiles();
  let supprimes = 0;
  while (fichiers.hasNext()) {
    const f = fichiers.next();
    if (f.getDateCreated().getTime() < limite) { f.setTrashed(true); supprimes++; }
  }
  return supprimes;
}

function exportsPurgerAnciens() {
  const n = expPurger_(expDossierBrut_());
  console.log(n + " export(s) mis à la corbeille.");
  return n;
}

function expDossier_() {
  const dossier = expDossierBrut_();
  expPurgerSiBesoin_(dossier);
  return dossier;
}

function expDossierBrut_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty(EXP_PROP_DOSSIER);
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (err) { /* supprimé : on le recrée */ }
  }
  const parents = DriveApp.getFileById(dispSs_().getId()).getParents();
  const parent = parents.hasNext() ? parents.next() : DriveApp.getRootFolder();
  const existants = parent.getFoldersByName(DISP_CFG.EXPORTS_DOSSIER);
  const dossier = existants.hasNext() ? existants.next() : parent.createFolder(DISP_CFG.EXPORTS_DOSSIER);
  props.setProperty(EXP_PROP_DOSSIER, dossier.getId());
  return dossier;
}

function expCreerDoc_(nom, remplir) {
  const complet = nom + " " + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd HH'h'mm");
  const dossier = expDossier_();
  const doc = DocumentApp.create(complet);
  const corps = doc.getBody();
  corps.setMarginTop(40).setMarginBottom(40).setMarginLeft(45).setMarginRight(45);
  remplir(corps);
  doc.saveAndClose();
  const fichier = DriveApp.getFileById(doc.getId());
  fichier.moveTo(dossier);
  const pdf = dossier.createFile(fichier.getAs(MimeType.PDF)).setName(complet + ".pdf");
  return { ok: true, nom: complet, doc: doc.getUrl(), pdf: pdf.getUrl() };
}

// Le document neuf contient déjà un paragraphe vide : il sert de premier titre.
// Le retour de setText n'est pas utilisable ici (l'erreur « reading 'setHeading' » en vient) : on garde le paragraphe dans une variable.
function expTitre_(corps, index, texte) {
  let p;
  if (index === 0 && corps.getNumChildren() === 1 && corps.getChild(0).getType() === DocumentApp.ElementType.PARAGRAPH) {
    p = corps.getChild(0).asParagraph();
    p.setText(texte);
  } else {
    p = corps.appendParagraph(texte);
  }
  p.setHeading(DocumentApp.ParagraphHeading.HEADING1);
}

function expSousTitre_(corps, texte) {
  corps.appendParagraph(texte).editAsText().setFontSize(9).setForegroundColor("#777777");
}

function expTable_(corps, entetes, lignes, largeurs) {
  const table = corps.appendTable([entetes].concat(lignes.map(l => l.map(v => String(v === undefined || v === null ? "" : v)))));
  table.setBorderColor("#999999");
  const tete = table.getRow(0);
  for (let c = 0; c < entetes.length; c++) {
    tete.getCell(c).setBackgroundColor("#e0e0e0").editAsText().setBold(true);
    if (largeurs && largeurs[c]) table.setColumnWidth(c, largeurs[c]);
  }
  return table;
}

// "Vendredi 24", "vendredi" -> "vendredi" (clé de JOURS_FESTIVAL) ; inconnu -> ""
function expCleJour_(texte) {
  const t = String(texte || "").toLowerCase();
  return Object.keys(DISP_CFG.JOURS_FESTIVAL).find(j => t.indexOf(j) !== -1) || "";
}

function expDateLongue_(cle, langue) {
  const iso = DISP_CFG.JOURS_FESTIVAL[cle];
  if (!iso) return cle;
  const [a, m, j] = iso.split("-").map(Number);
  const date = new Date(a, m - 1, j);
  return langue === "en"
    ? EXP_JOURS.en[date.getDay()] + " " + j + " " + EXP_MOIS.en[m - 1]
    : EXP_JOURS.fr[date.getDay()] + " " + j + " " + EXP_MOIS.fr[m - 1];
}

function expMajuscule_(t) {
  return t.charAt(0).toUpperCase() + t.slice(1);
}

// "22:45 - 00:00" -> minutes depuis 06:00 (la nuit compte avec la soirée) ; vide -> très tard
function expMinutes_(h) {
  const m = String(h || "").match(/(\d{1,2}):(\d{2})/);
  if (!m) return 9999;
  const t = Number(m[1]) * 60 + Number(m[2]);
  return t < DISP_CFG.HEURE_DEBUT_JOURNEE * 60 ? t + 1440 : t;
}

function expMaintenant_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "dd/MM 'à' HH:mm");
}
