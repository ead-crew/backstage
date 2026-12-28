/**
 * APPLI MOBILE - COMPTES
 * Onglet _Comptes App : Nom | Rôles (runner, loges, dispatch, séparés par des virgules) | Runner (nom dans _Runners)
 * | Code (haché, jamais en clair) | Actif | Dernière connexion.
 * Connexion par nom + code personnel, ou par lien magique à usage unique (envoyé par WhatsApp avec l'identifiant et le code).
 * Code : 6 chiffres, ou 10 caractères pour les rôles sensibles (API_ROLES_SENSIBLES, minimum 8 exigé à la connexion).
 * Codes hachés en HMAC-SHA-256 itéré avec un secret serveur (Script Properties), jamais dans la feuille.
 * Blocage progressif après ESSAIS_MAX échecs : 10 min, puis 1 h, puis 24 h ; les admins sont prévenus par notification.
 * Session stockée côté serveur : 3 jours, renouvelée à chaque usage (au plus une écriture par jour), 10 jours au maximum
 * depuis la connexion. L'admin peut déconnecter un compte ou tout le monde (action « sessionsRevoquer »).
 */

const API_CFG = {
  SHEET_COMPTES: "_Comptes App",
  DUREE_SESSION_JOURS: 3,
  SESSION_MAX_JOURS: 10,
  ESSAIS_MAX: 5,
  BLOCAGE_MINUTES: 10,
  BLOCAGE_PALIERS_MINUTES: [10, 60, 1440], // 1er, 2e puis 3e blocage et suivants
  BLOCAGE_OUBLI_HEURES: 48,                // sans échec pendant ce délai, on repart au premier palier
  CODE_COURT: 6,                           // chiffres
  CODE_LONG: 10,                           // caractères (alphabet sans O/0/I/1/L), pour les rôles sensibles
  CODE_LONG_MIN: 8,                        // longueur minimale acceptée pour un rôle sensible
  HACHAGE_ITERATIONS: 300,
  LIEN_HEURES: 168,                        // validité du lien magique (7 jours)
  LIEN_HEURES_SENSIBLE: 48,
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
  return { nom: user.nom, roles: user.roles, runner: user.runner, notifsDiscretes: apiNotifsDiscret_(user.nom) };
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
  const compte = apiCompteParNom_(nom);
  // Blocage progressif : conservé en Script Properties pour les comptes qui existent (un inconnu ne remplit pas les propriétés),
  // en cache seulement pour un nom qui n'existe pas.
  const cleEssais = connu ? "app_" + empreinte : "compte_" + cleNom;
  const persistant = !!compte;
  const restant = apiBlocRestantMs_(props, cache, cleEssais, persistant);
  if (restant > 0) {
    return { ok: false, message: "Trop d'essais" + (connu ? "" : " sur ce compte depuis des appareils inconnus") +
      ". Réessaie dans " + apiDureeTexte_(restant) + ", ou demande un lien au dispatch." };
  }

  const valide = !!compte && compte.actif && !!compte.hash && apiCodeValide_(compte, code);
  if (!valide) {
    const bloc = apiBlocEchec_(props, cache, cleEssais, persistant);
    if (bloc && compte) apiAlerterBlocage_(compte, bloc, connu);
    return { ok: false, message: bloc
      ? "Trop d'essais. Réessaie dans " + apiDureeTexte_(bloc.minutes * 60000) + ", ou demande un lien au dispatch."
      : "Nom ou code incorrect." };
  }
  // Code juste mais trop court pour un rôle sensible : pas de session, il faut un nouveau code long.
  if (apiCompteSensible_(compte) && apiNormaliserCode_(code).length < API_CFG.CODE_LONG_MIN) {
    return { ok: false, message: "Ton compte exige maintenant un code plus long. Demande-en un nouveau à l'admin." };
  }
  if (!compte.roles.length) return { ok: false, message: "Aucun rôle sur ton compte : demande au dispatch." };

  apiBlocEffacer_(props, cache, cleEssais);
  return apiOuvrirSession_(props, compte, cleNom, empreinte);
}

// Session de 10 jours pour un compte authentifié (code ou lien). L'appareil devient « connu » du compte
// (les plus anciens sont oubliés au-delà de 5).
function apiOuvrirSession_(props, compte, cleNom, empreinte) {
  if (empreinte) {
    const liste = [empreinte].concat(apiAppareilsDuCompte_(props, cleNom).filter(e => e !== empreinte)).slice(0, API_APPAREILS_MAX);
    props.setProperty("API_APPAREILS_" + apiNormaliser_(compte.nom).slice(0, 80), JSON.stringify(liste));
  }
  apiPurgerSessions_(props);
  const jeton = Utilities.getUuid() + Utilities.getUuid();
  const debut = Date.now();
  const fin = debut + API_CFG.DUREE_SESSION_JOURS * 86400000;
  props.setProperty("API_SESSION_" + apiHash_(jeton), JSON.stringify({ nom: compte.nom, fin, debut }));
  dispSs_().getSheetByName(API_CFG.SHEET_COMPTES).getRange(compte.ligne, API_COL.DERNIERE).setValue(new Date());
  return { ok: true, token: jeton, utilisateur: apiProfil_(compte), jetonFirebase: apiJetonFirebase_(compte) };
}

// ==========================================
// BLOCAGE PROGRESSIF
// ==========================================
// État { n: échecs du palier en cours, niveau: nombre de blocages déjà subis, jusqua: ms, dernier: ms }.

function apiBlocLire_(props, cache, cle, persistant) {
  try {
    const brut = persistant ? props.getProperty("API_BLOC_" + cle) : cache.get("api_bloc_" + cle);
    return brut ? JSON.parse(brut) : { n: 0, niveau: 0, jusqua: 0, dernier: 0 };
  } catch (err) {
    return { n: 0, niveau: 0, jusqua: 0, dernier: 0 };
  }
}

function apiBlocRestantMs_(props, cache, cle, persistant) {
  return Math.max(0, apiBlocLire_(props, cache, cle, persistant).jusqua - Date.now());
}

function apiBlocEffacer_(props, cache, cle) {
  props.deleteProperty("API_BLOC_" + cle);
  cache.remove("api_bloc_" + cle);
}

// Enregistre un échec. Renvoie { niveau, minutes } quand cet échec déclenche un blocage, sinon null.
function apiBlocEchec_(props, cache, cle, persistant) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(8000)) return null;
  try {
    const maintenant = Date.now();
    let etat = apiBlocLire_(props, cache, cle, persistant);
    if (etat.dernier && etat.dernier < maintenant - API_CFG.BLOCAGE_OUBLI_HEURES * 3600000 && etat.jusqua < maintenant) {
      etat = { n: 0, niveau: 0, jusqua: 0, dernier: 0 };
    }
    etat.n++;
    etat.dernier = maintenant;
    let bloc = null;
    if (etat.n >= API_CFG.ESSAIS_MAX) {
      etat.n = 0;
      etat.niveau++;
      const paliers = API_CFG.BLOCAGE_PALIERS_MINUTES;
      const minutes = paliers[Math.min(etat.niveau, paliers.length) - 1];
      etat.jusqua = maintenant + minutes * 60000;
      bloc = { niveau: etat.niveau, minutes: minutes };
    }
    if (persistant) props.setProperty("API_BLOC_" + cle, JSON.stringify(etat));
    else cache.put("api_bloc_" + cle, JSON.stringify(etat), 21600);
    return bloc;
  } finally {
    lock.releaseLock();
  }
}

function apiDureeTexte_(ms) {
  const min = Math.ceil(ms / 60000);
  if (min >= 120) return Math.ceil(min / 60) + " h";
  return min + " min";
}

// Prévient les admins (notification, même avant l'ouverture des notifications : c'est une alerte de sécurité).
function apiAlerterBlocage_(compte, bloc, appareilConnu) {
  console.warn("Blocage de connexion : " + compte.nom + " (palier " + bloc.niveau + ", " + bloc.minutes + " min, appareil " + (appareilConnu ? "connu" : "inconnu") + ")");
  try {
    const admins = apiNomsParRole_("admin");
    if (!admins.length) return;
    apiEnvoyerPush_(admins, "🔒 Connexion bloquée : " + compte.nom,
      API_CFG.ESSAIS_MAX + " codes faux (appareil " + (appareilConnu ? "connu" : "inconnu") + "), bloqué " + apiDureeTexte_(bloc.minutes * 60000) +
      (bloc.niveau > 1 ? " · palier " + bloc.niveau : "") + ". Si ce n'est pas lui, quelqu'un devine son code.");
  } catch (err) {
    console.error("Alerte de blocage : " + err.message);
  }
}

// ==========================================
// LIEN MAGIQUE (usage unique)
// ==========================================
// Le jeton voyage dans le fragment de l'adresse (« #lien=… ») : jamais envoyé à un serveur ni lu par l'aperçu de WhatsApp.
// Seul son empreinte est gardée ici. Un nouveau lien ou un nouveau code annule les précédents.

function apiCreerLien_(compte) {
  const props = PropertiesService.getScriptProperties();
  apiRetirerLiens_(props, compte.nom);
  const jeton = Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, "");
  const heures = apiCompteSensible_(compte) ? API_CFG.LIEN_HEURES_SENSIBLE : API_CFG.LIEN_HEURES;
  props.setProperty("API_LIEN_" + apiHash_(jeton), JSON.stringify({ nom: compte.nom, fin: Date.now() + heures * 3600000 }));
  return { jeton: jeton, heures: heures };
}

function apiRetirerLiens_(props, nom) {
  const cle = apiNormaliser_(nom);
  const toutes = props.getProperties();
  Object.keys(toutes).forEach(k => {
    if (k.indexOf("API_LIEN_") !== 0) return;
    try {
      const l = JSON.parse(toutes[k]);
      if (l.fin < Date.now() || apiNormaliser_(l.nom) === cle) props.deleteProperty(k);
    } catch (err) {
      props.deleteProperty(k);
    }
  });
}

function apiConnexionLien_(lien, appareil) {
  const cache = CacheService.getScriptCache();
  const props = PropertiesService.getScriptProperties();
  const jeton = String(lien || "").trim();
  // Plafond global d'essais de liens faux (le jeton fait 128 bits : c'est surtout pour rester propre).
  const echecs = Number(cache.get("api_lien_echecs") || 0);
  if (echecs >= 30) return { ok: false, message: "Trop d'essais. Réessaie dans quelques minutes." };
  const refus = () => {
    cache.put("api_lien_echecs", String(echecs + 1), 600);
    return { ok: false, message: "Lien invalide ou déjà utilisé." };
  };
  if (!/^[\w-]{32,128}$/.test(jeton)) return refus();

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, message: "Serveur occupé, réessaie dans quelques secondes." };
  let donnees = null;
  try {
    const cle = "API_LIEN_" + apiHash_(jeton);
    const brut = props.getProperty(cle);
    if (brut) {
      props.deleteProperty(cle); // usage unique : consommé même s'il est expiré
      donnees = JSON.parse(brut);
    }
  } finally {
    lock.releaseLock();
  }
  if (!donnees) return refus();
  if (donnees.fin < Date.now()) return { ok: false, message: "Lien expiré. Demande-en un nouveau au dispatch." };

  API_COMPTES_CACHE = null;
  const compte = apiCompteParNom_(donnees.nom);
  if (!compte || !compte.actif) return { ok: false, message: "Compte désactivé : demande au dispatch." };
  if (!compte.roles.length) return { ok: false, message: "Aucun rôle sur ton compte : demande au dispatch." };
  const cleNom = apiNormaliser_(compte.nom).slice(0, 80);
  return apiOuvrirSession_(props, compte, cleNom, apiAppareilEmpreinte_(cleNom, appareil));
}

// ==========================================
// CODES : FORMAT, GÉNÉRATION, HACHAGE
// ==========================================

function apiCompteSensible_(compte) {
  return (compte.roles || []).some(r => API_ROLES_SENSIBLES.indexOf(r) !== -1);
}

// Saisie tolérante : majuscules, sans espaces ni tirets (« abcde-fghjk » = « ABCDEFGHJK »).
function apiNormaliserCode_(code) {
  return String(code || "").toUpperCase().replace(/[\s-]+/g, "");
}

// Tirage uniforme (rejet des octets qui biaiseraient le modulo) à partir d'octets aléatoires Apps Script.
function apiTirer_(longueur, alphabet) {
  const limite = 256 - (256 % alphabet.length);
  let sortie = "";
  while (sortie.length < longueur) {
    const octets = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid() + Date.now(), Utilities.Charset.UTF_8);
    for (let i = 0; i < octets.length && sortie.length < longueur; i++) {
      const o = octets[i] & 255;
      if (o < limite) sortie += alphabet.charAt(o % alphabet.length);
    }
  }
  return sortie;
}

// Nouveau code en clair, à transmettre une seule fois : 10 caractères (« ABCDE-FGHJK ») pour un compte sensible, sinon 6 chiffres.
function apiNouveauCode_(compte) {
  if (!apiCompteSensible_(compte)) return apiTirer_(API_CFG.CODE_COURT, "0123456789");
  const c = apiTirer_(API_CFG.CODE_LONG, "ABCDEFGHJKMNPQRSTUVWXYZ23456789");
  return c.slice(0, 5) + "-" + c.slice(5);
}

// Rend le code du compte (écrit haché dans la feuille) et retire la confiance des anciens appareils et les anciens liens.
function apiDefinirCode_(compte, code) {
  dispSs_().getSheetByName(API_CFG.SHEET_COMPTES).getRange(compte.ligne, API_COL.CODE).setValue(apiHashCode_(apiNormaliserCode_(code)));
  apiOublierAppareils_(compte.nom);
  const cleNom = apiNormaliser_(compte.nom).slice(0, 80);
  const props = PropertiesService.getScriptProperties();
  props.deleteProperty("API_BLOC_compte_" + cleNom); // un nouveau code remet les compteurs à zéro
  apiRetirerLiens_(props, compte.nom);
  // Un nouveau code (téléphone perdu, code compromis) ferme les sessions ouvertes, sauf celle de l'admin qui le génère pour lui-même.
  if (apiNormaliser_(API_UTILISATEUR) !== cleNom) apiRevoquerSessions_(compte.nom, null);
}

function apiSecret_() {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty("API_SECRET");
  if (!secret) {
    // Créé à la première génération de code (sous le verrou du dispatch) : ne jamais le supprimer, tous les codes en dépendent.
    secret = apiTirer_(64, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789");
    props.setProperty("API_SECRET", secret);
  }
  return secret;
}

// HMAC-SHA-256 itéré avec un secret serveur absent de la feuille : « v2$… ». La feuille seule ne permet aucune attaque hors ligne.
function apiHashCode_(code) {
  const cle = Utilities.newBlob(apiSecret_()).getBytes();
  let h = Utilities.computeHmacSha256Signature(Utilities.newBlob("code:" + code).getBytes(), cle);
  for (let i = 1; i < API_CFG.HACHAGE_ITERATIONS; i++) h = Utilities.computeHmacSha256Signature(h, cle);
  return "v2$" + Utilities.base64EncodeWebSafe(h).replace(/=+$/, "");
}

function apiEgal_(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

// Vérifie le code. Les anciens hachages (SHA-256 + sel global) restent acceptés une fois et sont réécrits en « v2$ ».
function apiCodeValide_(compte, code) {
  const saisi = apiNormaliserCode_(code);
  if (!saisi || saisi.length > 64) return false;
  if (compte.hash.indexOf("v2$") === 0) return apiEgal_(apiHashCode_(saisi), compte.hash);
  if (!apiEgal_(apiHash_(saisi), compte.hash)) return false;
  try {
    dispSs_().getSheetByName(API_CFG.SHEET_COMPTES).getRange(compte.ligne, API_COL.CODE).setValue(apiHashCode_(saisi));
  } catch (err) {
    console.error("Migration du hachage : " + err.message);
  }
  return true;
}

function apiUtilisateurDuJeton_(jeton) {
  if (!jeton) return null;
  const props = PropertiesService.getScriptProperties();
  const cle = "API_SESSION_" + apiHash_(jeton);
  const brut = props.getProperty(cle);
  if (!brut) return null;
  const session = JSON.parse(brut);
  const maintenant = Date.now();
  if (session.fin < maintenant) return null;
  // Anciennes sessions (10 jours, sans « debut ») : le plafond se calcule depuis la fin.
  const debut = session.debut || session.fin - API_CFG.SESSION_MAX_JOURS * 86400000;
  const limite = debut + API_CFG.SESSION_MAX_JOURS * 86400000;
  if (limite < maintenant) return null;
  const compte = apiCompteParNom_(session.nom);
  if (!compte || !compte.actif || !compte.roles.length) return null;
  // Session glissante : renouvelée au plus une fois par jour, jamais au-delà du plafond depuis la connexion.
  const dureeMs = API_CFG.DUREE_SESSION_JOURS * 86400000;
  if (session.fin - maintenant < dureeMs - 86400000) {
    props.setProperty(cle, JSON.stringify({ nom: session.nom, debut, fin: Math.min(maintenant + dureeMs, limite) }));
  }
  return compte;
}

function apiDeconnexion_(jeton) {
  PropertiesService.getScriptProperties().deleteProperty("API_SESSION_" + apiHash_(jeton));
}

// Ferme les sessions d'un compte (nom), ou de tous les comptes (nom vide). « sauf » = jeton de session à garder (celui de l'admin).
// Les liens magiques non utilisés du compte sont retirés aussi. Renvoie le nombre de sessions fermées.
function apiRevoquerSessions_(nom, sauf) {
  const props = PropertiesService.getScriptProperties();
  const cible = nom ? apiNormaliser_(nom) : "";
  const gardee = sauf ? "API_SESSION_" + apiHash_(sauf) : "";
  const toutes = props.getProperties();
  let fermees = 0;
  Object.keys(toutes).forEach(k => {
    if (k.indexOf("API_SESSION_") !== 0 || k === gardee) return;
    try {
      if (cible && apiNormaliser_(JSON.parse(toutes[k]).nom) !== cible) return;
    } catch (err) { /* propriété abîmée : supprimée */ }
    props.deleteProperty(k);
    fermees++;
  });
  if (cible) apiRetirerLiens_(props, nom);
  return fermees;
}

function apiPurgerSessions_(props) {
  // Le ménage lit toutes les propriétés du script : au plus une fois toutes les 10 minutes (pas à chaque connexion).
  const cache = CacheService.getScriptCache();
  if (cache.get("api_purge_sessions")) return;
  cache.put("api_purge_sessions", "1", 600);
  const maintenant = Date.now();
  const toutes = props.getProperties();
  Object.keys(toutes).forEach(k => {
    const session = k.indexOf("API_SESSION_") === 0, lien = k.indexOf("API_LIEN_") === 0, bloc = k.indexOf("API_BLOC_") === 0;
    if (!session && !lien && !bloc) return;
    try {
      const e = JSON.parse(toutes[k]);
      // Compteurs de blocage : oubliés après 48 h sans échec (et blocage terminé).
      const perime = bloc ? e.jusqua < maintenant && e.dernier < maintenant - API_CFG.BLOCAGE_OUBLI_HEURES * 3600000 : e.fin < maintenant;
      if (perime) props.deleteProperty(k);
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
    const code = apiNouveauCode_(c);
    apiDefinirCode_(c, code);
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
