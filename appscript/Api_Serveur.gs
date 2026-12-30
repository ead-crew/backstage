/**
 * APPLI MOBILE - API
 * Point d'entrée de l'appli installée sur les téléphones (hébergée sur GitHub Pages).
 * Requêtes POST au format JSON : { app: "ead-runs", action, token, params }.
 * Déploiement dédié : Application Web, exécuter en tant que « Moi », accès « Tout le monde ».
 * Seul point d'entrée public du projet : toute requête qui n'est pas de l'appli est refusée.
 */

const API_MARQUEUR = "ead-runs";
const API_TAILLE_MORCEAU = 30000;
let API_UTILISATEUR = null;
// Écritures refusées pendant le retour à la normale du mode secours ; les riders le sont aussi pendant tout le secours.
const API_ACTIONS_RIDERS = ["cocherProduit", "enregistrerProduit", "supprimerProduit", "photo", "riderSynchroniser", "riderImporter", "artisteEnregistrer",
  "inventaireImporter", "inventaireRenommer", "inventaireEnregistrer"];
const API_ACTIONS_ECRITURE = API_ACTIONS_RIDERS.concat(["statut", "enregistrerRun", "ajouterRun", "lierArtiste", "synchroRun"]);

function doPost(e) {
  let req = null;
  try {
    req = JSON.parse(e.postData.contents);
  } catch (err) {
    req = null;
  }
  if (!req || req.app !== API_MARQUEUR) return apiJson_({ ok: false, message: "Requête inconnue." });
  return apiJson_(apiRouter_(req));
}

// Requêtes par minute et par session (l'appli en envoie ~4 par minute au repos ; la marge couvre le renvoi d'une file hors ligne).
const API_LIMITE_PAR_MINUTE = 120;

function apiLimiteAtteinte_(jeton) {
  const cache = CacheService.getScriptCache();
  const cle = "api_rl_" + String(jeton).slice(0, 16) + "_" + Math.floor(Date.now() / 60000);
  const n = Number(cache.get(cle) || 0) + 1;
  cache.put(cle, String(n), 120);
  return n > API_LIMITE_PAR_MINUTE;
}

// Journal d'audit (onglet _Journal du classeur) des actions sensibles : comptes, sessions, créations d'artistes,
// renommages d'inventaire et exports de données personnelles. L'action est notée à la demande, même si elle est refusée ensuite
// (le détail du refus n'est pas dans le journal). Les statuts de runs et le mode secours ont déjà leur propre journal.
const API_ACTIONS_AUDIT = ["compteEnregistrer", "compteNouveauCode", "sessionsRevoquer", "artisteEnregistrer", "inventaireImporter",
  "inventaireRenommer", "exportFdr", "exportRiders", "exportRepas", "exportImmat", "exportCommande", "recapFdr", "texteRuns",
  "fdrEquipeAcces", "fdrEquipeRevoquer", "fdrEquipeSession", "fdrEquipeEffacer"];

function apiAuditer_(user, action, p) {
  if (API_ACTIONS_AUDIT.indexOf(action) === -1) return;
  try {
    const detail = ["nom", "id", "idArtiste", "sheet", "jour", "tous"].filter(k => p[k] !== undefined && p[k] !== "")
      .map(k => k + "=" + String(p[k]).slice(0, 40)).join(" ").slice(0, 200);
    dispFeuilleJournal_(dispSs_()).appendRow([new Date(), user.nom, "", "", "Audit : " + action, "", "", detail]);
  } catch (err) {
    console.error("Journal d'audit : " + err.message);
  }
}

function apiJson_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function apiRouter_(req) {
  const p = req.params || {};
  try {
    if (req.action === "connexion") return apiConnexion_(p.nom, p.code, p.appareil);
    if (req.action === "connexionLien") return apiConnexionLien_(p.lien, p.appareil);

    // Page FDR des artistes (Fdr_Serveur.gs) : sessions à part, sans compte. Traitées avant le contrôle des comptes.
    if (req.action === "fdrOuvrir") return fdrOuvrir_(p);
    if (req.action === "fdrLire") return fdrAvecSession_(req, false, fdrContenuPage_);
    if (req.action === "fdrEnregistrer") return fdrAvecSession_(req, true, fdrEnregistrer_);
    if (req.action === "fdrEnvoyer") return fdrAvecSession_(req, true, fdrEnvoyer_);
    if (req.action === "fdrFichierAjouter") return fdrAvecSession_(req, true, fdrFichierAjouter_);
    if (req.action === "fdrFichierSupprimer") return fdrAvecSession_(req, true, fdrFichierSupprimer_);
    if (req.action === "fdrFichierLire") return fdrAvecSession_(req, false, fdrFichierLire_);
    if (req.action === "fdrWord") return fdrAvecSession_(req, false, fdrWord_);

    const user = apiUtilisateurDuJeton_(req.token);
    if (!user) return { ok: false, auth: false, message: "Session expirée, reconnecte-toi." };
    API_UTILISATEUR = user.nom;
    const est = role => user.roles.indexOf(role) !== -1;
    const peut = capacite => apiPeut_(user, capacite);
    const refus = { ok: false, message: "Ton compte n'a pas accès à cette action." };

    // Plafond de requêtes par session : un jeton volé ou un téléphone qui boucle ne peut pas épuiser les quotas Apps Script.
    if (apiLimiteAtteinte_(req.token)) return { ok: false, message: "Trop de requêtes : patiente une minute." };
    apiAuditer_(user, req.action, p);

    // Mode secours (Secours_Serveur.gs) : réglage lisible par tous, modifiable par l'admin seulement.
    if (req.action === "secours") return { ok: true, secours: secoursEtat_() };
    if (req.action === "secoursSignaler") return secoursSignaler_(user, p.message);
    if (req.action === "secoursActiver") return est("admin") ? secoursActiver_(user, p.raison) : refus;
    if (req.action === "secoursDesactiver") return est("admin") ? secoursDesactiver_(user) : refus;
    const secours = secoursEtat_();
    if (secours.actif && API_ACTIONS_ECRITURE.indexOf(req.action) !== -1) {
      if (secours.retour) return { ok: false, secours: secours, message: "Retour à la normale en cours : les modifications sont fermées quelques minutes." };
      if (API_ACTIONS_RIDERS.indexOf(req.action) !== -1) return { ok: false, secours: secours, message: "Mode secours : les riders sont en lecture seule." };
    }

    switch (req.action) {
      case "moi":
        return { ok: true, utilisateur: apiProfil_(user), secours: secoursEtat_() };
      case "jetonFirebase":
        // Le jeton Firebase dure une heure : l'app le renouvelle avant expiration, avec la session.
        return { ok: true, jetonFirebase: apiJetonFirebase_(user) };
      case "deconnexion":
        // Le jeton de notification de l'appareil ne doit plus recevoir les alertes de ce compte.
        apiDesabonnerPush_(p.push);
        apiDeconnexion_(req.token);
        return { ok: true };
      case "poll":
        // Le média ne voit pas qui est connecté (liste de présence du dispatch).
        const sondage = dispPoll_();
        if (!peut("timeline")) sondage.presence = [];
        return Object.assign({ ok: true, secours: secoursEtat_() }, sondage);
      case "donnees":
        return { ok: true, donnees: apiDonneesPour_(user) };
      case "statut":
        if (peut("statut")) return dispChangerStatut_(p, null);
        if (est("runner") && user.runner) return dispChangerStatut_(p, user.runner);
        return refus;
      case "abonnerPush":
        return apiAbonnerPush_(user, p.jeton);
      case "testPush": {
        // Une notification de test toutes les 30 s au plus par compte (pas de spam vers les appareils).
        const cleTest = "api_test_push_" + apiNormaliser_(user.nom);
        if (CacheService.getScriptCache().get(cleTest)) return { ok: false, message: "Patiente quelques secondes avant un nouveau test." };
        CacheService.getScriptCache().put(cleTest, "1", 30);
        return apiEnvoyerPush_([user.nom], "🔔 Test", "Les notifications marchent sur cet appareil.");
      }
      case "notifsDiscret":
        return apiReglerNotifsDiscret_(user, p.actif === true);
      case "sessionsRevoquer": {
        // Admin : déconnecte un compte (nom) ou tout le monde (tous), sauf la session de l'admin qui le demande.
        if (!est("admin")) return refus;
        if (p.tous !== true && !String(p.nom || "").trim()) return { ok: false, message: "Indique le compte à déconnecter." };
        return { ok: true, fermees: apiRevoquerSessions_(p.tous === true ? "" : String(p.nom), req.token) };
      }
      case "enregistrerRun":
        return peut("runsEdition") ? dispEnregistrerRun_(p) : refus;
      case "ajouterRun":
        return peut("runsEdition") ? dispAjouterRun_(p) : refus;
      case "lierArtiste":
        return peut("runsEdition") ? dispLierArtiste_(p) : refus;
      case "cocherProduit":
        return peut("cocher") ? logCocher_(p) : refus;
      case "enregistrerProduit":
        return peut("ridersEdition") ? logEnregistrerProduit_(p) : refus;
      case "supprimerProduit":
        return peut("ridersEdition") ? logSupprimerProduit_(p) : refus;
      case "photo":
        return peut("ridersEdition") ? logPhoto_(p) : refus;
      // Pages de préparation (Api_Bureau.gs)
      case "artisteEnregistrer":
        return peut("artistesEdition") ? burArtisteEnregistrer_(p) : refus;
      case "listesFiche":
        return peut("artistesEdition") ? burListesFiche_() : refus;
      case "riderImporter":
        return peut("ridersEdition") ? burRiderImporter_(p.idArtiste) : refus;
      case "riderSynchroniser":
        return peut("ridersEdition") ? burRiderSynchroniser_(p.idArtiste) : refus;
      case "inventaireImporter":
        return peut("inventaire") ? burInventaireImporter_() : refus;
      case "inventaireRenommer":
        return peut("inventaire") ? burInventaireRenommer_(p) : refus;
      case "inventaireEntetes":
        return peut("inventaire") ? burInventaireEntetes_() : refus;
      case "inventaireEnregistrer":
        return peut("inventaire") ? burInventaireEnregistrer_(p) : refus;
      case "comptesListe":
        return peut("comptes") ? burComptesListe_() : refus;
      case "compteEnregistrer":
        return peut("comptes") ? burCompteEnregistrer_(user, p) : refus;
      case "compteNouveauCode":
        return peut("comptes") ? burCompteNouveauCode_(p) : refus;
      case "exportImmat":
        return peut("exports") ? expImmatriculations_() : refus;
      case "exportRepas":
        return peut("exports") ? expRepas_() : refus;
      case "texteRuns":
        return peut("fdr") ? expTexteRuns_(p) : refus;
      case "recapFdr":
        return peut("fdr") ? expRecapFdr_(p) : refus;
      case "exportFdr":
        return peut("fdr") ? expFdr_(p) : refus;
      case "exportRiders":
        return peut("exports") ? expRiders_(p) : refus;
      case "exportCommande":
        // Bon de commande : réservé à ceux qui gèrent l'inventaire (creation-rider, admin).
        return peut("inventaire") ? expCommande_(p) : refus;
      // Noms envoyés par app.js (les fonctions géo_ gardent leur nom côté serveur).
      case "geoService":
        return est("runner") && user.runner ? geoService_(user.runner, p) : refus;
      case "geoPause":
        return est("runner") && user.runner ? geoPause_(user.runner, p) : refus;
      case "geoPosition":
        return est("runner") && user.runner ? geoPosition_(user.runner, p) : refus;
      case "jArrive":
        // Secours sans GPS : gros bouton du runner.
        return est("runner") && user.runner ? apiJArrive_(user.runner) : refus;
      case "notifsReglage":
        return est("admin") ? apiNotifsReglage_(p) : refus;
      case "carte":
        return peut("carte") ? geoCarte_() : refus;
      // Écrans terrain (Api_Terrain.gs)
      case "artisteRunner":
        return est("runner") && user.runner ? terArtisteRunner_(user, p) : refus;
      case "timeline":
        return peut("timeline") ? terTimeline_() : refus;
      case "arrivees":
        return peut("arrivees") ? terArrivees_() : refus;
      // FDR artiste, côté équipe
      case "fdrEquipeStatut":
        return peut("fdrGestion") ? fdrEquipeStatut_(p) : refus;
      case "fdrEquipeResume":
        return peut("fdrGestion") ? fdrEquipeResume_() : refus;
      case "fdrEquipeAcces":
        return peut("fdrGestion") ? fdrEquipeAcces_(p) : refus;
      case "fdrEquipeRevoquer":
        return peut("fdrGestion") ? fdrEquipeRevoquer_(p) : refus;
      case "fdrEquipeLimite":
        return peut("fdrGestion") ? fdrEquipeLimite_(p) : refus;
      case "fdrEquipeSession":
        return peut("fdrGestion") ? fdrEquipeSession_(user, p) : refus;
      case "fdrEquipeEffacer":
        return peut("fdrGestion") ? fdrEquipeEffacer_(p) : refus;
      case "synchroRun":
        // Écrit tout de suite un run modifié dans l'appli vers sa fiche (Sync_Serveur.gs).
        return syncRunApi_(p.key, user, peut("statut") || peut("runsEdition"));
      default:
        return { ok: false, message: "Action inconnue : " + req.action };
    }
  } catch (err) {
    console.error("API " + req.action + " : " + err.message + "\n" + err.stack);
    return { ok: false, message: "Erreur serveur : " + err.message };
  }
}

// Lecture complète des fiches mise en cache par version : 25 téléphones ne relisent pas 40 onglets chacun.
function apiDonneesCompletes_() {
  const version = dispVersion_();
  const cache = CacheService.getScriptCache();
  const tete = cache.get("api_data_tete");
  if (tete) {
    const t = JSON.parse(tete);
    if (t.version === version) {
      const morceaux = cache.getAll(t.cles);
      if (t.cles.every(k => morceaux[k] !== undefined && morceaux[k] !== null)) {
        return JSON.parse(t.cles.map(k => morceaux[k]).join(""));
      }
    }
  }

  const data = dispGetData_();
  delete data.utilisateur;
  const json = JSON.stringify(data);
  const valeurs = {};
  const cles = [];
  for (let i = 0; i * API_TAILLE_MORCEAU < json.length; i++) {
    const cle = "api_data_" + i;
    cles.push(cle);
    valeurs[cle] = json.slice(i * API_TAILLE_MORCEAU, (i + 1) * API_TAILLE_MORCEAU);
  }
  cache.putAll(valeurs, 21600);
  cache.put("api_data_tete", JSON.stringify({ version: data.version, cles }), 21600);
  return data;
}

function apiDonneesPour_(user) {
  const d = apiDonneesCompletes_();
  const profil = apiProfil_(user);
  if (apiPeut_(user, "vueDispatch")) return Object.assign(d, { utilisateur: profil });

  // Média seul : rien que son écran « Arrivées » (action « arrivees »). On ne lui envoie ni artistes, ni runs,
  // ni runners (téléphones), ni lieux.
  if (!apiPeut_(user, "timeline") && !apiPeut_(user, "contacts")) {
    return {
      version: d.version, utilisateur: profil, artistes: [], loges: null, runs: [], runners: [], lieux: [], adresses: {},
      lieuFestival: d.lieuFestival, jours: d.jours, statuts: d.statuts, sens: d.sens, trajets: {}, trajetDefaut: d.trajetDefaut,
      pollSecondes: d.pollSecondes, geoEnvoiSecondes: d.geoEnvoiSecondes, geoConduiteSecondes: d.geoConduiteSecondes
    };
  }

  const garder = {};
  d.runs.forEach(r => {
    const aMoi = user.roles.indexOf("runner") !== -1 && user.runner && r.runner === user.runner;
    const festival = apiPeut_(user, "vueLoges") && (r.lieuPu === d.lieuFestival || r.lieuDo === d.lieuFestival);
    if (aMoi || festival) garder[r.key] = Object.assign({}, r, { dispos: [], suggestion: "" });
  });
  const runs = Object.keys(garder).map(k => garder[k]);
  const fiches = {};
  runs.forEach(r => r.artistes.forEach(a => (fiches[a.sheet] = true)));
  const loges = apiPeut_(user, "vueLoges");
  // Même cloisonnement que la collection Firestore « contacts » : sans ce droit (cuisine seule), ni téléphone ni infos de contact.
  const sansContact = !apiPeut_(user, "contacts");
  const retirerContact = a => sansContact ? Object.assign({}, a, { tel: "", infosContact: "", contact: "" }) : a;
  let blocLoges = loges ? d.loges : null;
  if (blocLoges && sansContact && Array.isArray(blocLoges.crew)) {
    blocLoges = Object.assign({}, blocLoges, { crew: blocLoges.crew.map(c => Object.assign({}, c, { tel: "" })) });
  }

  return {
    version: d.version,
    utilisateur: profil,
    artistes: (loges ? d.artistes : d.artistes.filter(a => fiches[a.sheet]).map(a => Object.assign({}, a, { rider: [], invitations: [] }))).map(retirerContact),
    loges: blocLoges,
    runs,
    runners: d.runners,
    lieux: d.lieux,
    adresses: d.adresses,
    lieuFestival: d.lieuFestival,
    jours: d.jours,
    statuts: d.statuts,
    sens: d.sens,
    trajets: {},
    trajetDefaut: d.trajetDefaut,
    pollSecondes: d.pollSecondes,
    geoEnvoiSecondes: d.geoEnvoiSecondes,
    geoConduiteSecondes: d.geoConduiteSecondes
  };
}
