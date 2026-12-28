/**
 * APPLI MOBILE - COMPTES
 * Onglet _Comptes App : Nom | Rôles (runner, loges, dispatch, séparés par des virgules) | Runner (nom dans _Runners)
 * | Code (haché, jamais en clair) | Actif | Dernière connexion.
 * Connexion par nom + code personnel à 6 chiffres, session de 10 jours stockée côté serveur.
 */

const API_CFG = {
  SHEET_COMPTES: "_Comptes App",
  DUREE_SESSION_JOURS: 10,
  ESSAIS_MAX: 5,
  BLOCAGE_MINUTES: 10,
  RAPPEL_MINUTES: 17,       // le rappel part entre 17 et 12 min avant le pick-up (déclencheur toutes les 5 min)
  RAPPEL_MINUTES_MIN: 12
};
const API_COL = { NOM: 1, ROLES: 2, RUNNER: 3, CODE: 4, ACTIF: 5, DERNIERE: 6, TEL: 7 };

let API_COMPTES_CACHE = null;

function apiComptes_() {
  if (API_COMPTES_CACHE) return API_COMPTES_CACHE;
  const sheet = dispSs_().getSheetByName(API_CFG.SHEET_COMPTES);
  API_COMPTES_CACHE = [];
  if (!sheet || sheet.getLastRow() < 2) return API_COMPTES_CACHE;
  sheet.getRange(2, 1, sheet.getLastRow() - 1, API_COL.ACTIF).getValues().forEach((v, i) => {
    const nom = String(v[API_COL.NOM - 1]).trim();
    if (!nom) return;
    API_COMPTES_CACHE.push({
      ligne: i + 2,
      nom,
      roles: apiRolesDe_(v[API_COL.ROLES - 1]),
      runner: String(v[API_COL.RUNNER - 1]).trim(),
      hash: String(v[API_COL.CODE - 1]).trim(),
      actif: v[API_COL.ACTIF - 1] === true || String(v[API_COL.ACTIF - 1]).toUpperCase() === "TRUE"
    });
  });
  return API_COMPTES_CACHE;
}

function apiCompteParNom_(nom) {
  const cle = apiNormaliser_(nom);
  return apiComptes_().find(c => apiNormaliser_(c.nom) === cle) || null;
}

function apiProfil_(user) {
  return { nom: user.nom, roles: user.roles, runner: user.runner };
}

// Limite des essais de code, sans qu'un inconnu puisse enfermer dehors les vrais utilisateurs :
// - appareil déjà connu du compte (il s'est déjà connecté avec le bon code) : son propre compteur d'essais, seul ;
// - appareil inconnu : un compteur partagé par compte (même plafond qu'avant, donc le pas de force brute reste borné) ;
//   les échecs d'un inconnu ne touchent jamais le compteur d'un appareil connu.
// L'identifiant d'appareil est aléatoire, gardé par l'appli ; le serveur ne garde que son empreinte (5 appareils par compte).
const API_APPAREILS_MAX = 5;

function apiAppareilEmpreinte_(cleNom, appareil) {
  const id = String(appareil || "");
  return /^[\w-]{20,64}$/.test(id) ? apiHash_("appareil:" + cleNom + ":" + id) : "";
}

function apiAppareilsDuCompte_(props, cleNom) {
  try { return JSON.parse(props.getProperty("API_APPAREILS_" + cleNom) || "[]"); } catch (err) { return []; }
}

// Un nouveau code (compte nouveau ou code régénéré) retire la confiance accordée aux anciens appareils.
function apiOublierAppareils_(nom) {
  PropertiesService.getScriptProperties().deleteProperty("API_APPAREILS_" + apiNormaliser_(nom));
}

function apiConnexion_(nom, code, appareil) {
  const cache = CacheService.getScriptCache();
  const props = PropertiesService.getScriptProperties();
  const cleNom = apiNormaliser_(nom).slice(0, 80);
  const empreinte = apiAppareilEmpreinte_(cleNom, appareil);
  const connu = !!empreinte && apiAppareilsDuCompte_(props, cleNom).indexOf(empreinte) !== -1;
  // Compteur de l'appareil connu, ou compteur partagé des appareils inconnus du compte.
  const cleEssais = connu ? "api_essais_app_" + empreinte : "api_essais_" + cleNom;
  const essais = Number(cache.get(cleEssais) || 0);
  if (essais >= API_CFG.ESSAIS_MAX) {
    return { ok: false, message: connu
      ? "Trop d'essais. Attends " + API_CFG.BLOCAGE_MINUTES + " minutes."
      : "Trop d'essais sur ce compte depuis des appareils inconnus. Attends " + API_CFG.BLOCAGE_MINUTES + " minutes, ou demande au dispatch." };
  }

  const compte = apiCompteParNom_(nom);
  if (!compte || !compte.actif || !compte.hash || !code || apiHash_(String(code).trim()) !== compte.hash) {
    cache.put(cleEssais, String(essais + 1), API_CFG.BLOCAGE_MINUTES * 60);
    return { ok: false, message: "Nom ou code incorrect." };
  }
  if (!compte.roles.length) return { ok: false, message: "Aucun rôle sur ton compte : demande au dispatch." };

  cache.remove(cleEssais);
  // Le bon code a été donné depuis cet appareil : il devient connu (les plus anciens sont oubliés au-delà de 5).
  if (empreinte) {
    const liste = [empreinte].concat(apiAppareilsDuCompte_(props, cleNom).filter(e => e !== empreinte)).slice(0, API_APPAREILS_MAX);
    props.setProperty("API_APPAREILS_" + apiNormaliser_(compte.nom).slice(0, 80), JSON.stringify(liste));
  }
  apiPurgerSessions_(props);
  const jeton = Utilities.getUuid() + Utilities.getUuid();
  const fin = Date.now() + API_CFG.DUREE_SESSION_JOURS * 86400000;
  props.setProperty("API_SESSION_" + apiHash_(jeton), JSON.stringify({ nom: compte.nom, fin }));
  dispSs_().getSheetByName(API_CFG.SHEET_COMPTES).getRange(compte.ligne, API_COL.DERNIERE).setValue(new Date());
  return { ok: true, token: jeton, utilisateur: apiProfil_(compte), jetonFirebase: apiJetonFirebase_(compte) };
}

function apiUtilisateurDuJeton_(jeton) {
  if (!jeton) return null;
  const brut = PropertiesService.getScriptProperties().getProperty("API_SESSION_" + apiHash_(jeton));
  if (!brut) return null;
  const session = JSON.parse(brut);
  if (session.fin < Date.now()) return null;
  const compte = apiCompteParNom_(session.nom);
  return compte && compte.actif && compte.roles.length ? compte : null;
}

function apiDeconnexion_(jeton) {
  PropertiesService.getScriptProperties().deleteProperty("API_SESSION_" + apiHash_(jeton));
}

function apiPurgerSessions_(props) {
  const maintenant = Date.now();
  const toutes = props.getProperties();
  Object.keys(toutes).forEach(k => {
    if (k.indexOf("API_SESSION_") !== 0) return;
    try {
      if (JSON.parse(toutes[k]).fin < maintenant) props.deleteProperty(k);
    } catch (err) {
      props.deleteProperty(k);
    }
  });
}

function apiHash_(texte) {
  const props = PropertiesService.getScriptProperties();
  let sel = props.getProperty("API_SEL");
  if (!sel) {
    sel = Utilities.getUuid();
    props.setProperty("API_SEL", sel);
  }
  const octets = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, sel + ":" + texte, Utilities.Charset.UTF_8);
  return Utilities.base64EncodeWebSafe(octets).replace(/=+$/, "");
}

function apiNormaliser_(texte) {
  return String(texte || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
}

// ==========================================
// MENU : CODES PERSONNELS
// ==========================================

// Donne un code aux comptes qui n'en ont pas (vide la case Code d'une personne pour lui en redonner un).
function apiGenererCodes() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(API_CFG.SHEET_COMPTES);
  if (!sheet) {
    SpreadsheetApp.getUi().alert("Lance d'abord 🚐 Dispatch > ⚙️ Installer / réparer.");
    return;
  }
  API_COMPTES_CACHE = null;
  const nouveaux = [];
  apiComptes_().forEach(c => {
    if (c.hash) return;
    const code = String(parseInt(Utilities.getUuid().replace(/\D/g, "").slice(0, 9), 10) % 1000000).padStart(6, "0");
    sheet.getRange(c.ligne, API_COL.CODE).setValue(apiHash_(code));
    apiOublierAppareils_(c.nom);
    nouveaux.push([c.nom, code]);
  });
  if (!nouveaux.length) {
    SpreadsheetApp.getUi().alert("Tous les comptes ont déjà un code. Vide la case « Code » d'une personne pour lui en générer un nouveau.");
    return;
  }
  const lignes = nouveaux.map(([n, c]) => "<tr><td>" + apiEchapper_(n) + "</td><td><b>" + c + "</b></td></tr>").join("");
  const html = HtmlService.createHtmlOutput(
    '<div style="font-family:sans-serif"><p>Note ces codes et transmets-les à chacun : ils ne seront plus jamais affichés.</p>' +
    '<table cellpadding="6" style="border-collapse:collapse">' + lignes + "</table></div>"
  ).setWidth(420).setHeight(Math.min(120 + nouveaux.length * 34, 600));
  SpreadsheetApp.getUi().showModalDialog(html, "Codes personnels");
}

function apiInstallerComptes_(ss) {
  let sheet = ss.getSheetByName(API_CFG.SHEET_COMPTES);
  if (sheet) return sheet;
  sheet = ss.insertSheet(API_CFG.SHEET_COMPTES);
  sheet.getRange(1, 1, 1, 6).setValues([["Nom", "Rôles", "Runner", "Code (haché)", "Actif", "Dernière connexion"]])
    .setFontWeight("bold").setBackground("#d9d9d9");
  const runners = ss.getSheetByName(DISP_CFG.SHEET_RUNNERS);
  const lignes = [];
  if (runners && runners.getLastRow() > 1) {
    runners.getRange(2, 1, runners.getLastRow() - 1, 2).getValues().forEach(([nom, type]) => {
      if (nom && type === "Runner") lignes.push([nom, "runner", nom, "", true, ""]);
    });
  }
  if (lignes.length) sheet.getRange(2, 1, lignes.length, 6).setValues(lignes);
  sheet.getRange("E2:E").insertCheckboxes();
  sheet.getRange("F2:F").setNumberFormat("dd/mm HH:mm");
  sheet.getRange("B2:B").setNote("Rôles (séparés par des virgules) : " + API_ROLES.join(", ") + ". « dispatch » = dispatch-run.");
  if (runners) {
    sheet.getRange("C2:C").setDataValidation(SpreadsheetApp.newDataValidation()
      .requireValueInRange(runners.getRange("A2:A"), true).setAllowInvalid(false).build());
  }
  sheet.getRange("D2:D").setFontColor("#999999");
  sheet.setFrozenRows(1);
  sheet.autoResizeColumns(1, 6);
  return sheet;
}

function apiEchapper_(texte) {
  return String(texte).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
}
