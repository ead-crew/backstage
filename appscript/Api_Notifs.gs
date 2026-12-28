/**
 * APPLI MOBILE - NOTIFICATIONS PUSH (Firebase Cloud Messaging, gratuit)
 * Qui reçoit quoi :
 *  - runner   : run attribué, modifié, annulé, rappel 15 min avant le pick-up ;
 *  - arrivée d'un artiste au festival (à 1 km, une seule alerte par run) : loges, cuisine, media, dispatch-run, admin ;
 *  - run annulé : le runner concerné et l'admin ;
 *  - « En Route », « Artiste OK » et les autres changements de statut : aucune notification.
 * Rien ne part avant l'heure de début des notifications (réglage admin, vendredi 23 juillet 2027 à 12 h par défaut),
 * sauf le bouton « Tester » de l'écran Moi.
 * Configuration : menu 🚐 Dispatch > 🔔 Configurer les notifications (clé du compte de service Firebase + adresse de l'appli).
 */

const API_PROP_FCM = "API_FCM_COMPTE_SERVICE";
const API_PROP_URL_APP = "API_URL_APPLI";
const API_PROP_RAPPELS = "API_RAPPELS_ENVOYES";
const API_PROP_NOTIFS_DEBUT = "API_NOTIFS_DEBUT";
const API_PROP_ESTIMEES = "API_ARRIVEES_ESTIMEES"; // clé du run -> { t, runner, artistes, lieu } (secours sans GPS)
const API_JETONS_MAX = 5;

// ==========================================
// ABONNEMENTS
// ==========================================

function apiAbonnerPush_(user, jeton) {
  if (!jeton || jeton.length > 400) return { ok: false, message: "Jeton de notification invalide." };
  const props = PropertiesService.getScriptProperties();
  const cle = apiClePush_(user.nom);
  // Un appareil ne reçoit que les notifications du dernier compte connecté : on retire son jeton des autres comptes
  // (cas d'une déconnexion faite hors réseau).
  apiRetirerJetonPush_(props, jeton, cle);
  const jetons = JSON.parse(props.getProperty(cle) || "[]").filter(j => j !== jeton);
  jetons.unshift(jeton);
  props.setProperty(cle, JSON.stringify(jetons.slice(0, API_JETONS_MAX)));
  props.setProperty("API_PUSHIDX_" + apiHash_(jeton), cle);
  return { ok: true };
}

// Déconnexion : le jeton de cet appareil est retiré de tous les comptes.
function apiDesabonnerPush_(jeton) {
  if (!jeton || jeton.length > 400) return { ok: true };
  apiRetirerJetonPush_(PropertiesService.getScriptProperties(), jeton, null);
  return { ok: true };
}

// Réglage personnel « notifications discrètes » : liste des comptes (noms normalisés) dont les notifications
// n'affichent aucun détail sur l'écran verrouillé.
const API_PROP_DISCRETS = "API_NOTIFS_DISCRETES";

function apiNotifsDiscretes_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty(API_PROP_DISCRETS) || "[]"); } catch (err) { return []; }
}

function apiNotifsDiscret_(nom) {
  return apiNotifsDiscretes_().indexOf(apiNormaliser_(nom)) !== -1;
}

function apiReglerNotifsDiscret_(user, actif) {
  const cle = apiNormaliser_(user.nom);
  const liste = apiNotifsDiscretes_().filter(n => n !== cle);
  if (actif === true) liste.push(cle);
  PropertiesService.getScriptProperties().setProperty(API_PROP_DISCRETS, JSON.stringify(liste));
  return { ok: true, discret: actif === true };
}

// Retire un jeton des listes « API_PUSH_ » de tous les comptes, sauf la clé « sauf » (ou aucune si null).
// Un index « API_PUSHIDX_<empreinte du jeton> -> compte propriétaire » évite de relire toutes les propriétés du script (sessions,
// liens, blocages…) à chaque abonnement ou déconnexion. Sans index (jeton enregistré avant son existence), on balaie tout une fois.
function apiRetirerJetonPush_(props, jeton, sauf) {
  const cleIndex = "API_PUSHIDX_" + apiHash_(jeton);
  const proprietaire = props.getProperty(cleIndex);
  if (proprietaire) {
    if (proprietaire !== sauf) {
      const jetons = JSON.parse(props.getProperty(proprietaire) || "[]");
      const garder = jetons.filter(j => j !== jeton);
      if (garder.length !== jetons.length) props.setProperty(proprietaire, JSON.stringify(garder));
    }
    if (!sauf) props.deleteProperty(cleIndex);
    return;
  }
  const toutes = props.getProperties();
  Object.keys(toutes).forEach(k => {
    if (k.indexOf("API_PUSH_") !== 0 || k === sauf) return;
    const jetons = JSON.parse(toutes[k] || "[]");
    const garder = jetons.filter(j => j !== jeton);
    if (garder.length !== jetons.length) props.setProperty(k, JSON.stringify(garder));
  });
}

function apiClePush_(nom) {
  return "API_PUSH_" + apiNormaliser_(nom).replace(/[^a-z0-9]/g, "_");
}

// ==========================================
// RÈGLES : QUI EST PRÉVENU DE QUOI
// ==========================================

function dispNotifier_(evt) {
  const auteur = dispUtilisateur_();
  const qui = evt.artistes.join(" + ");
  const apres = evt.apres;
  const resume = apiResumeRun_(apres, evt.jour) + " · " + qui;
  const envois = [];
  const runnerAvant = evt.avant ? evt.avant.runner : "";

  if (evt.type === "creation" || evt.type === "modif") {
    const nouveau = apres.runner !== runnerAvant;
    if (nouveau && apiCompteDuRunner_(apres.runner)) {
      envois.push([[apiCompteDuRunner_(apres.runner).nom], "🚐 Nouveau run", resume, "runs"]);
    }
    if (nouveau && runnerAvant && apiCompteDuRunner_(runnerAvant)) {
      envois.push([[apiCompteDuRunner_(runnerAvant).nom], "❌ Run retiré", resume, "runs"]);
    }
    if (!nouveau && evt.avant && apiCompteDuRunner_(apres.runner)) {
      const annule = apres.statut === DISP_CFG.STATUT_ANNULE && evt.avant.statut !== DISP_CFG.STATUT_ANNULE;
      const change = evt.jour !== evt.jourAvant ||
        ["pu", "do"].some(c => dispParseHeure_(evt.avant[c]) !== dispParseHeure_(apres[c])) ||
        ["lieuPu", "lieuDo", "pax", "commentaire"].some(c => String(evt.avant[c]) !== String(apres[c]));
      if (annule) envois.push([[apiCompteDuRunner_(apres.runner).nom].concat(apiNomsParRole_("admin")), "🚫 Run annulé", resume]);
      else if (change) envois.push([[apiCompteDuRunner_(apres.runner).nom], "✏️ Run modifié", resume, "runs"]);
    }
  }

  // Les statuts ne notifient personne, sauf : run annulé (runner concerné + admin) et, à défaut d'alerte à 1 km, l'arrivée au festival.
  if (evt.type === "statut") {
    const runner = apres.runner;
    const versFestival = apres.lieuDo === DISP_CFG.LIEU_FESTIVAL;
    if (apres.statut === DISP_CFG.STATUT_ANNULE) {
      const compte = apiCompteDuRunner_(runner);
      envois.push([(compte ? [compte.nom] : []).concat(apiNomsParRole_("admin")), "🚫 Run annulé", resume]);
    } else if (apres.statut === "Artiste OK" && versFestival) {
      // Secours sans GPS : on garde l'heure d'arrivée estimée, l'alerte partira à l'approche de cette heure (apiRappels).
      apiPlanifierArriveeEstimee_(evt.key, apres, qui);
    } else if (apres.statut === "Terminé" && versFestival) {
      apiAlerterArrivee_(evt.key, qui, runner, "Déposé au festival par " + runner, "🎪 " + qui + " est arrivé");
    }
    if (apres.statut !== "Artiste OK") apiOublierArriveeEstimee_(evt.key);
  }

  envois.forEach(([noms, titre, corps, onglet]) => {
    const cibles = Array.from(new Set(noms)).filter(n => n !== auteur);
    apiNotifierSiOuvert_(cibles, titre, corps, onglet);
  });
}

// ==========================================
// DÉBUT DES NOTIFICATIONS ET ARRIVÉE AU FESTIVAL
// ==========================================

// Heure (ms) avant laquelle aucune notification ne part. Réglage admin, sinon valeur par défaut de DISP_CFG.
function apiNotifsDebutMs_() {
  const brut = PropertiesService.getScriptProperties().getProperty(API_PROP_NOTIFS_DEBUT) || DISP_CFG.NOTIFS_DEBUT_DEFAUT;
  const t = new Date(brut).getTime();
  return isNaN(t) ? new Date(DISP_CFG.NOTIFS_DEBUT_DEFAUT).getTime() : t;
}

function apiNotifsOuvertes_() {
  return Date.now() >= apiNotifsDebutMs_();
}

// Toute notification automatique passe par ici (le bouton « Tester » appelle directement apiEnvoyerPush_).
function apiNotifierSiOuvert_(noms, titre, corps, onglet) {
  if (!noms.length || !apiNotifsOuvertes_()) return { ok: false, message: "Notifications pas encore ouvertes." };
  return apiEnvoyerPush_(noms, titre, corps, onglet);
}

// Qui est prévenu de l'arrivée d'un artiste : loges, cuisine, media, dispatch-run et admin (sauf le conducteur).
function apiNomsArrivee_(runner) {
  const conducteur = apiCompteDuRunner_(runner);
  return Array.from(new Set(["loges", "cuisine", "media", "dispatch-run", "admin"].reduce((l, r) => l.concat(apiNomsParRole_(r)), [])))
    .filter(n => !conducteur || n !== conducteur.nom);
}

// Une seule alerte d'arrivée par run, quelle que soit la source (GPS à 1 km, « J'arrive », estimation, « Terminé »).
// Renvoie true si l'alerte est partie maintenant.
function apiAlerterArrivee_(cleRun, qui, runner, corps, titre) {
  if (!cleRun) return false;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return false;
  try {
    const props = PropertiesService.getScriptProperties();
    const envoyees = JSON.parse(props.getProperty(GEO_PROP_ALERTES) || "{}");
    const maintenant = Date.now();
    Object.keys(envoyees).forEach(k => { if (envoyees[k] < maintenant - 86400000) delete envoyees[k]; });
    if (envoyees[cleRun]) return false;
    if (!apiNotifsOuvertes_()) return false; // pas d'alerte « consommée » avant l'ouverture : elle pourra partir ensuite
    envoyees[cleRun] = maintenant;
    props.setProperty(GEO_PROP_ALERTES, JSON.stringify(envoyees));
  } finally {
    lock.releaseLock();
  }
  apiOublierArriveeEstimee_(cleRun);
  const cibles = apiNomsArrivee_(runner);
  if (cibles.length) apiEnvoyerPush_(cibles, titre, corps, "loges");
  return true;
}

function apiArriveeEnvoyee_(cleRun) {
  const envoyees = JSON.parse(PropertiesService.getScriptProperties().getProperty(GEO_PROP_ALERTES) || "{}");
  return !!envoyees[cleRun];
}

// Estimation sans GPS : « Artiste OK » + temps de trajet du run (onglet _Trajets).
function apiPlanifierArriveeEstimee_(cle, run, qui) {
  if (!cle) return;
  const d = apiDonneesCompletes_();
  const minutes = dispTrajet_({ trajets: d.trajets || {} }, run.lieuPu, run.lieuDo);
  const t = Date.now() + minutes * 60000;
  const props = PropertiesService.getScriptProperties();
  const estimees = JSON.parse(props.getProperty(API_PROP_ESTIMEES) || "{}");
  estimees[cle] = { t, runner: run.runner, artistes: qui, creee: Date.now() };
  props.setProperty(API_PROP_ESTIMEES, JSON.stringify(estimees));
}

function apiOublierArriveeEstimee_(cleRun) {
  if (!cleRun) return;
  const props = PropertiesService.getScriptProperties();
  const estimees = JSON.parse(props.getProperty(API_PROP_ESTIMEES) || "{}");
  if (estimees[cleRun]) {
    delete estimees[cleRun];
    props.setProperty(API_PROP_ESTIMEES, JSON.stringify(estimees));
  }
}

// Alertes « arrivée estimée vers HH:MM » : envoyées 10 min avant l'heure estimée si ni le GPS ni « J'arrive » n'ont alerté.
function apiArriveesEstimees_() {
  const props = PropertiesService.getScriptProperties();
  const estimees = JSON.parse(props.getProperty(API_PROP_ESTIMEES) || "{}");
  const maintenant = Date.now();
  Object.keys(estimees).forEach(cle => {
    const e = estimees[cle];
    if (e.creee < maintenant - 86400000) { delete estimees[cle]; return; }
    if (maintenant < e.t - 10 * 60000) return;
    const heure = Utilities.formatDate(new Date(e.t), Session.getScriptTimeZone(), "HH:mm");
    apiAlerterArrivee_(cle, e.artistes, e.runner, "Avec " + e.runner + " (estimation sans GPS)",
      "🚐 " + e.artistes + " : arrivée estimée vers " + heure);
  });
  props.setProperty(API_PROP_ESTIMEES, JSON.stringify(
    Object.keys(estimees).reduce((o, k) => { if (estimees[k].creee >= maintenant - 86400000) o[k] = estimees[k]; return o; }, {})));
}

// Réglage admin : heure de début des notifications (« 2027-07-23T12:00 », heure de Paris).
function apiNotifsReglage_(p) {
  const props = PropertiesService.getScriptProperties();
  if (p && p.debut) {
    let t = NaN;
    try {
      t = Utilities.parseDate(String(p.debut).trim().slice(0, 16), "Europe/Paris", "yyyy-MM-dd'T'HH:mm").getTime();
    } catch (err) { /* date invalide */ }
    if (isNaN(t)) return { ok: false, message: "Date invalide." };
    props.setProperty(API_PROP_NOTIFS_DEBUT, new Date(t).toISOString());
  }
  const ms = apiNotifsDebutMs_();
  return { ok: true, debutMs: ms, ouvertes: Date.now() >= ms };
}

// Bouton « J'arrive » du runner (secours sans GPS) : alerte d'arrivée pour son run « Artiste OK » vers le festival.
function apiJArrive_(runner) {
  const d = apiDonneesCompletes_();
  const run = d.runs.find(r => r.runner === runner && r.statut === "Artiste OK" && r.lieuDo === DISP_CFG.LIEU_FESTIVAL);
  if (!run) return { ok: false, message: "Aucun run « Artiste OK » vers le festival." };
  const qui = run.artistes.map(a => a.nom).join(" + ");
  const parti = apiAlerterArrivee_(run.key, qui, runner, "Avec " + runner + (run.pax ? " · " + run.pax + " pers." : ""),
    "🚐 " + qui + " arrive");
  if (!parti && !apiNotifsOuvertes_()) return { ok: true, message: "Notifications pas encore ouvertes." };
  return { ok: true, message: parti ? "Alerte envoyée." : "Alerte déjà envoyée pour ce run." };
}

// Déclencheur toutes les 5 minutes : rappel au runner avant chaque pick-up.
function apiRappels() {
  if (!apiNotifsOuvertes_()) return;
  apiArriveesEstimees_();
  const data = apiDonneesCompletes_();
  const maintenant = Date.now();
  const props = PropertiesService.getScriptProperties();
  const envoyes = JSON.parse(props.getProperty(API_PROP_RAPPELS) || "{}");
  Object.keys(envoyes).forEach(k => { if (envoyes[k] < maintenant - 86400000) delete envoyes[k]; });

  data.runs.forEach(r => {
    if (!r.debutMs || r.statut !== DISP_CFG.STATUTS[0]) return;
    const reste = r.debutMs - maintenant;
    const cle = r.key + "@" + r.debutMs;
    const compte = apiCompteDuRunner_(r.runner);
    if (!compte || envoyes[cle] || reste <= 0 || reste > API_CFG.RAPPEL_MINUTES * 60000 || reste < API_CFG.RAPPEL_MINUTES_MIN * 60000) return;
    const minutes = Math.round(reste / 60000);
    apiEnvoyerPush_([compte.nom], "⏰ Dans " + minutes + " min",
      "Pick-up " + r.pu + " " + dispLieuCourt_(r.lieuPu) + " → " + dispLieuCourt_(r.lieuDo) + " · " + r.artistes.map(a => a.nom).join(" + "), "runs");
    envoyes[cle] = r.debutMs;
  });
  props.setProperty(API_PROP_RAPPELS, JSON.stringify(envoyes));
}

function apiResumeRun_(r, jour) {
  return (jour ? jour.slice(0, 3) + " " : "") + r.pu + " · " + dispLieuCourt_(r.lieuPu) + " → " + dispLieuCourt_(r.lieuDo) +
    (r.pax ? " · " + r.pax + "p" : "");
}

function apiCompteDuRunner_(runner) {
  if (!runner || runner === DISP_CFG.RUNNER_A_ATTRIBUER) return null;
  return apiComptes_().find(c => c.actif && c.roles.indexOf("runner") !== -1 && c.runner === runner) || null;
}

function apiNomsParRole_(role) {
  return apiComptes_().filter(c => c.actif && c.roles.indexOf(role) !== -1).map(c => c.nom);
}

// ==========================================
// ENVOI FIREBASE
// ==========================================

// onglet (facultatif) : onglet de l'appli ouvert au clic sur la notification (ex. "runs", "loges"). Un compte sans cet onglet arrive sur son premier onglet.
function apiEnvoyerPush_(noms, titre, corps, onglet) {
  const props = PropertiesService.getScriptProperties();
  const brut = props.getProperty(API_PROP_FCM);
  if (!brut) return { ok: false, message: "Notifications pas encore configurées (menu 🚐 Dispatch)." };
  const compte = JSON.parse(brut);
  const urlAppli = props.getProperty(API_PROP_URL_APP) || "";
  const lien = urlAppli && onglet ? urlAppli + (urlAppli.indexOf("?") === -1 ? "?" : "&") + "onglet=" + encodeURIComponent(onglet) : urlAppli;
  const acces = apiJetonFcm_(compte);

  const cibles = [];
  noms.forEach(nom => JSON.parse(props.getProperty(apiClePush_(nom)) || "[]").forEach(j => cibles.push({ nom, jeton: j })));
  if (!cibles.length) return { ok: false, message: "Aucun appareil abonné aux notifications." };

  // Compte en mode « discret » : rien de lisible sur l'écran verrouillé (ni artiste, ni lieu, ni heure).
  const discrets = apiNotifsDiscretes_();
  const requetes = cibles.map(c => {
    const discret = discrets.indexOf(apiNormaliser_(c.nom)) !== -1;
    const titreAffiche = discret ? "EAD Backstage" : titre;
    const corpsAffiche = discret ? "Nouvelle notification : ouvre l'appli pour la lire." : corps;
    return {
      url: "https://fcm.googleapis.com/v1/projects/" + compte.project_id + "/messages:send",
      method: "post",
      contentType: "application/json",
      headers: { Authorization: "Bearer " + acces },
      muteHttpExceptions: true,
      payload: JSON.stringify({
        message: {
          token: c.jeton,
          notification: { title: titreAffiche, body: corpsAffiche },
          webpush: {
            headers: { Urgency: "high" },
            notification: { icon: urlAppli ? urlAppli.replace(/\/?$/, "/") + "icons/icon-192.png" : undefined, tag: titreAffiche + corpsAffiche },
            data: { lien: lien, onglet: onglet || "" }
          }
        }
      })
    };
  });

  const reponses = UrlFetchApp.fetchAll(requetes);
  let envoyes = 0;
  const morts = {};
  reponses.forEach((rep, i) => {
    const code = rep.getResponseCode();
    if (code === 200) envoyes++;
    else if (code === 404 || /UNREGISTERED|registration-token-not-registered/.test(rep.getContentText())) {
      (morts[cibles[i].nom] = morts[cibles[i].nom] || []).push(cibles[i].jeton);
    } else {
      console.warn("FCM " + code + " : " + rep.getContentText().slice(0, 300));
    }
  });
  Object.keys(morts).forEach(nom => {
    const cle = apiClePush_(nom);
    const restants = JSON.parse(props.getProperty(cle) || "[]").filter(j => morts[nom].indexOf(j) === -1);
    props.setProperty(cle, JSON.stringify(restants));
  });
  return { ok: envoyes > 0, envoyes, message: envoyes ? envoyes + " notification(s) envoyée(s)." : "Aucune notification n'a pu partir." };
}

// Jeton d'accès Google à partir de la clé du compte de service (JWT signé), gardé 50 minutes.
function apiJetonFcm_(compte) {
  const cache = CacheService.getScriptCache();
  const enCache = cache.get("api_fcm_acces");
  if (enCache) return enCache;

  const b64 = o => Utilities.base64EncodeWebSafe(typeof o === "string" ? o : JSON.stringify(o)).replace(/=+$/, "");
  const maintenant = Math.floor(Date.now() / 1000);
  const entete = b64({ alg: "RS256", typ: "JWT" });
  const contenu = b64({
    iss: compte.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: maintenant,
    exp: maintenant + 3600
  });
  const signature = Utilities.base64EncodeWebSafe(
    Utilities.computeRsaSha256Signature(entete + "." + contenu, compte.private_key)).replace(/=+$/, "");
  const rep = UrlFetchApp.fetch("https://oauth2.googleapis.com/token", {
    method: "post",
    payload: { grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: entete + "." + contenu + "." + signature }
  });
  const acces = JSON.parse(rep.getContentText()).access_token;
  cache.put("api_fcm_acces", acces, 3000);
  return acces;
}

// ==========================================
// MENU : CONFIGURATION
// ==========================================

function apiConfigurerNotifs() {
  const ui = SpreadsheetApp.getUi();
  const props = PropertiesService.getScriptProperties();

  const cle = ui.prompt("Notifications (1/2)",
    "Colle le contenu du fichier JSON du compte de service Firebase\n(Console Firebase > Paramètres du projet > Comptes de service > Générer une nouvelle clé privée).\nLaisse vide pour garder la clé actuelle.",
    ui.ButtonSet.OK_CANCEL);
  if (cle.getSelectedButton() !== ui.Button.OK) return;
  const texte = cle.getResponseText().trim();
  if (texte) {
    let compte;
    try {
      compte = JSON.parse(texte);
    } catch (err) {
      ui.alert("Ce n'est pas un JSON valide.");
      return;
    }
    if (!compte.client_email || !compte.private_key || !compte.project_id) {
      ui.alert("Il manque client_email, private_key ou project_id : ce n'est pas une clé de compte de service.");
      return;
    }
    props.setProperty(API_PROP_FCM, JSON.stringify({ client_email: compte.client_email, private_key: compte.private_key, project_id: compte.project_id }));
    CacheService.getScriptCache().remove("api_fcm_acces");
  }

  const url = ui.prompt("Notifications (2/2)",
    "Adresse de l'appli sur GitHub Pages (ex : https://ton-pseudo.github.io/ead-backstage/).\nActuelle : " + (props.getProperty(API_PROP_URL_APP) || "aucune"),
    ui.ButtonSet.OK_CANCEL);
  if (url.getSelectedButton() === ui.Button.OK && url.getResponseText().trim()) {
    props.setProperty(API_PROP_URL_APP, url.getResponseText().trim());
  }

  try {
    apiJetonFcm_(JSON.parse(props.getProperty(API_PROP_FCM)));
    ui.alert("Connexion à Firebase OK. Chacun peut maintenant activer les notifications dans l'appli (onglet « Moi »).");
  } catch (err) {
    ui.alert("La connexion à Firebase a échoué : " + err.message);
  }
}
