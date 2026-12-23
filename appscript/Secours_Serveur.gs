/**
 * MODE SECOURS (lot 1, 2027) : l'appli passe par Apps Script et les fiches Google Sheets quand Firestore est bloqué
 * ou son quota atteint. Activé et désactivé par l'admin, pour tout le monde.
 * - Le réglage est stocké dans les propriétés du script (donc lisible pendant une panne de Firestore) et renvoyé par
 *   les actions « poll », « moi » et « secours ».
 * - En secours : l'API actuelle sert tout (donnees, poll, statut, enregistrerRun, ajouterRun, cartes, notifications).
 *   Les riders sont en lecture seule (écritures refusées ici). Les fiches sont la référence : la file de synchro vers
 *   Firestore n'est pas vidée.
 * - Retour à la normale : toutes les fiches sont remises dans la file (fiche -> Firestore), la file est vidée par le
 *   déclencheur d'une minute, et seulement alors le mode secours est levé. Pendant ce temps toute écriture est refusée.
 *   Les modifications restées en attente sur les téléphones sont départagées par l'appli, champ par champ.
 * - Les fonctions appelées par l'API se terminent par « _ ».
 */

const SECOURS_CFG = {
  PROP_ETAT: "SECOURS_ETAT",
  PROP_ALERTE: "SECOURS_DERNIERE_ALERTE",
  ALERTE_MIN_MS: 10 * 60 * 1000 // une alerte « Firestore en panne » par 10 min au plus
};

// État courant : { actif, retour, depuis, par, raison, derniereSynchro (ms, dernier passage Firestore -> fiches) }.
function secoursEtat_() {
  const props = PropertiesService.getScriptProperties();
  let etat = {};
  try {
    etat = JSON.parse(props.getProperty(SECOURS_CFG.PROP_ETAT) || "{}");
  } catch (err) {
    etat = {};
  }
  return {
    actif: etat.actif === true,
    retour: etat.actif === true && etat.retour === true,
    depuis: etat.depuis || 0,
    par: etat.par || "",
    raison: etat.raison || "",
    derniereSynchro: Number(props.getProperty(SYNC_SRV.PROP_PASSAGE)) || 0
  };
}

function secoursEcrire_(etat) {
  PropertiesService.getScriptProperties().setProperty(SECOURS_CFG.PROP_ETAT, JSON.stringify({
    actif: etat.actif, retour: etat.retour === true, depuis: etat.depuis, par: etat.par, raison: etat.raison
  }));
}

// Action « secoursActiver » (admin). Tente d'abord de recopier Firestore dans les fiches pour qu'elles soient à jour ;
// si Firestore ne répond plus, on bascule quand même.
function secoursActiver_(user, raison) {
  const actuel = secoursEtat_();
  if (actuel.actif && !actuel.retour) return { ok: true, secours: actuel };
  if (!actuel.actif) {
    try {
      PropertiesService.getScriptProperties().deleteProperty(SYNC_SRV.PROP_PASSAGE);
      syncPasseriodique();
    } catch (err) {
      console.error("Secours : dernière recopie Firestore -> fiches impossible : " + err.message);
    }
  }
  secoursEcrire_({ actif: true, retour: false, depuis: Date.now(), par: user.nom, raison: String(raison || "").slice(0, 200) });
  secoursJournal_("activé", user.nom, raison);
  return { ok: true, secours: secoursEtat_() };
}

// Action « secoursDesactiver » (admin) : lance le retour à la normale. Le mode secours reste actif (écritures
// fermées) tant que les fiches ne sont pas toutes recopiées dans Firestore.
function secoursDesactiver_(user) {
  const actuel = secoursEtat_();
  if (!actuel.actif) return { ok: true, secours: actuel };
  if (!actuel.retour) {
    syncProgrammerToutesFiches_();
    secoursEcrire_({ actif: true, retour: true, depuis: actuel.depuis, par: actuel.par, raison: actuel.raison });
    secoursJournal_("retour demandé", user.nom, "");
  }
  try {
    syncTraiterFile_(0);
  } catch (err) {
    console.error("Secours : envoi des fiches : " + err.message);
  }
  secoursVerifierRetour_();
  return { ok: true, secours: secoursEtat_() };
}

// Lève le mode secours quand le retour est demandé et que la file fiche -> Firestore est vide.
function secoursVerifierRetour_() {
  const etat = secoursEtat_();
  if (!etat.retour) return false;
  const props = PropertiesService.getScriptProperties();
  if (syncFileDepuisProprietes_(props.getProperties()).nb !== 0) return false;
  secoursEcrire_({ actif: false, retour: false, depuis: 0, par: "", raison: "" });
  secoursJournal_("désactivé", etat.par, "retour à la normale terminé");
  return true;
}

// Action « secoursSignaler » (tout compte connecté) : l'appli a détecté une erreur Firestore. Prévient les admins
// par notification, au plus une fois toutes les 10 min.
function secoursSignaler_(user, message) {
  const etat = secoursEtat_();
  if (etat.actif) return { ok: true, secours: etat };
  const props = PropertiesService.getScriptProperties();
  const maintenant = Date.now();
  if (maintenant - (Number(props.getProperty(SECOURS_CFG.PROP_ALERTE)) || 0) < SECOURS_CFG.ALERTE_MIN_MS) {
    return { ok: true, secours: etat, alerte: false };
  }
  props.setProperty(SECOURS_CFG.PROP_ALERTE, String(maintenant));
  const admins = apiComptes_().filter(c => c.actif && c.roles.indexOf("admin") !== -1).map(c => c.nom);
  let envoi = null;
  if (admins.length) {
    envoi = apiEnvoyerPush_(admins, "⚠️ Firestore ne répond plus", "Détecté chez " + user.nom + ". Active le mode secours dans l'appli si ça continue.");
  }
  secoursJournal_("panne signalée", user.nom, message);
  return { ok: true, secours: etat, alerte: true, envoi: envoi };
}

function secoursJournal_(evenement, qui, detail) {
  try {
    dispFeuilleJournal_(dispSs_()).appendRow([new Date(), "secours", qui || "", "", "Mode secours " + evenement, "", "", String(detail || "")]);
  } catch (err) {
    console.error("Secours : journal : " + err.message);
  }
}
