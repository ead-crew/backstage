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

function apiConnexion_(nom, code) {
  const cache = CacheService.getScriptCache();
  const cleEssais = "api_essais_" + apiNormaliser_(nom);
  const essais = Number(cache.get(cleEssais) || 0);
  if (essais >= API_CFG.ESSAIS_MAX) {
    return { ok: false, message: "Trop d'essais. Attends " + API_CFG.BLOCAGE_MINUTES + " minutes." };
  }

  const compte = apiCompteParNom_(nom);
  if (!compte || !compte.actif || !compte.hash || !code || apiHash_(String(code).trim()) !== compte.hash) {
    cache.put(cleEssais, String(essais + 1), API_CFG.BLOCAGE_MINUTES * 60);
    return { ok: false, message: "Nom ou code incorrect." };
  }
  if (!compte.roles.length) return { ok: false, message: "Aucun rôle sur ton compte : demande au dispatch." };

  cache.remove(cleEssais);
  const props = PropertiesService.getScriptProperties();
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
