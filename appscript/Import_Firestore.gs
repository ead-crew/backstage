/**
 * IMPORT FIRESTORE (lot 1, 2027).
 * Copie les données des fiches artistes du classeur (artistes, contacts, runs, runners, lieux) dans Firestore.
 * - importFirestoreApercu : lecture seule. Ne modifie pas Firestore. Renvoie et journalise le bilan et les anomalies.
 * - importFirestoreExecuter : écrit dans Firestore. Refusé tant que la propriété IMPORT_AUTORISE n'est pas « oui » ;
 *   la propriété est supprimée après chaque import réussi.
 * Écriture par le compte de service (FIREBASE_SA_JSON) : les règles Firestore ne s'appliquent pas à ce compte.
 * Idempotent : chaque document est remplacé à partir de son identifiant, relancer ne crée pas de doublon.
 * Pas inclus pour l'instant : riders (lot suivant), photos.
 * Lecture des données : mêmes fonctions que l'appli (dispLireFiches_, dispRegrouper_, dispAnalyser_).
 * Note : la lecture peut attribuer des identifiants aux runs qui n'en ont pas encore (comme l'appli le fait déjà).
 */

const IMPORT_CFG = {
  PROPRIETE_AUTORISE: "IMPORT_AUTORISE",
  TAILLE_LOT: 400, // Firestore accepte jusqu'à 500 écritures par requête
  SCOPE: "https://www.googleapis.com/auth/datastore",
  TOKEN_URL: "https://oauth2.googleapis.com/token",
  ARTISTE_CHAMPS: ["nom", "sheet", "stage", "jourShow", "hotel", "show", "soundcheck", "getIn", "comRuns", "comLoges",
    "comAutres", "langue", "loge", "vehicule", "installation", "backstage", "autres"]
};

// ---------- Conversion vers le format REST de Firestore ----------

// Valeur JavaScript -> valeur Firestore. L'ordre des tests compte : une Date est aussi un objet.
function fsValeur_(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(fsValeur_) } };
  if (typeof v === "object") return { mapValue: { fields: fsChamps_(v) } };
  return { stringValue: String(v) };
}

function fsChamps_(obj) {
  const champs = {};
  Object.keys(obj).forEach(k => {
    if (obj[k] !== undefined) champs[k] = fsValeur_(obj[k]);
  });
  return champs;
}

// Identifiant de document : pas de « / », pas d'espaces au bord. Vide = document impossible à créer.
function importIdDoc_(texte) {
  return String(texte || "").trim().replace(/\//g, "-");
}

// ---------- Documents ----------

function importArtisteDoc_(a) {
  const d = {};
  IMPORT_CFG.ARTISTE_CHAMPS.forEach(c => (d[c] = a[c] || ""));
  return d;
}

// Téléphones et emails séparés de la fiche artiste, pour limiter les accès.
function importContactDoc_(a) {
  return { tel: a.tel || "", infosContact: a.infosContact || "", contact: a.contact || "" };
}

// Téléphones des artistes d'un run : runs/{id}/contact/artistes. Lisible seulement par le runner de ce run (règles).
// telParFiche : nom de feuille (fiche artiste) -> fiche. Un membre de run porte l'identifiant de sa ligne, pas celui de l'artiste :
// on le rattache à sa fiche par le nom de la feuille.
function importContactsRunDoc_(r, telParFiche) {
  return {
    liste: r.artistes.map(m => {
      const fiche = telParFiche[m.sheet] || {};
      return { nom: m.nom || "", tel: fiche.tel || "" };
    })
  };
}

function importRunDoc_(r) {
  const s = dispSerialiser_(r);
  return {
    id: s.key,
    groupe: s.groupe || "",
    zone: s.zone,
    sens: s.sens || "",
    jour: s.jour || "", // jour calendaire (clé de JOURS_FESTIVAL), après minuit inclus
    date: r.debut || null, // date et heure réelles du pick-up
    pu: s.pu || "",
    do: s.do || "",
    lieuPu: s.lieuPu || "",
    lieuDo: s.lieuDo || "",
    pax: String(s.pax || "").trim(), // texte tel que saisi (« 2+1 » reste « 2+1 »), comme l'API
    statut: s.statut || "",
    runner: s.runner || "",
    commentaire: s.commentaire || "",
    artistes: s.artistes.map(m => ({ idArtiste: m.id || "", nom: m.nom || "", sheet: m.sheet || "" })),
    incoherent: r.incoherent === true
  };
}

// ---------- Lecture ----------

// Même enchaînement que dispGetData_ : identifiants manquants attribués, puis relecture pour avoir les bonnes clés.
function importLireDonnees_() {
  const ss = dispSs_();
  let lu = dispLireFiches_(ss);
  if (lu.lignes.some(l => !l.id)) {
    dispAssurerIds_(ss, lu.lignes.filter(l => !l.id));
    lu = dispLireFiches_(ss);
  }
  const refs = dispChargerReferentiels_(ss);
  const runs = dispAnalyser_(dispRegrouper_(lu.lignes), refs);
  return { artistes: lu.artistes, runs, refs };
}

// Prépare tous les documents et la liste des anomalies. Ne touche pas à Firestore.
function importPreparer_() {
  const { artistes, runs, refs } = importLireDonnees_();
  const docs = [];
  const anomalies = [];
  const vus = {};
  const telParFiche = {};
  const idParFiche = {};

  artistes.forEach(a => {
    const id = importIdDoc_(a.idArtiste);
    if (!id) return anomalies.push({ bloquante: true, texte: "Fiche « " + a.sheet + " » : identifiant artiste vide." });
    if (vus[id]) anomalies.push({ bloquante: true, texte: "Identifiant artiste en double : " + id + " (fiches « " + vus[id] + " » et « " + a.sheet + " »)." });
    vus[id] = a.sheet;
    telParFiche[a.sheet] = a;
    idParFiche[a.sheet] = id;
    docs.push({ chemin: "artistes/" + id, donnees: importArtisteDoc_(a) });
    docs.push({ chemin: "contacts/" + id, donnees: importContactDoc_(a) });
  });

  runs.forEach(r => {
    const d = importRunDoc_(r);
    const ou = (r.artistes[0] ? "fiche « " + r.artistes[0].sheet + " », ligne " + r.artistes[0].row : "") + " (run " + r.key + ")";
    const id = importIdDoc_(d.id);
    if (!id) return anomalies.push({ bloquante: true, texte: "Run sans identifiant " + ou + "." });
    if (!d.jour) anomalies.push({ bloquante: true, texte: "Jour du run inconnu " + ou + " : vérifie le jour du show et la colonne « jour forcé »." });
    if (!d.pu) anomalies.push({ bloquante: true, texte: "Heure de pick-up manquante " + ou + "." });
    if (r.incoherent) anomalies.push({ bloquante: true, texte: "Run partagé aux valeurs différentes entre fiches " + ou + " : aligne-les avant l'import." });
    if (r.puMin !== null && r.puMin < DISP_CFG.HEURE_DEBUT_JOURNEE * 60) anomalies.push({ bloquante: false, texte: "Pick-up après minuit " + ou + " : à relire." });
    if (d.lieuPu && !refs.adresses[d.lieuPu] && refs.lieux.indexOf(d.lieuPu) === -1) anomalies.push({ bloquante: false, texte: "Lieu inconnu « " + d.lieuPu + " » " + ou + "." });
    // Dans le run, « idArtiste » doit être l'identifiant de l'artiste (fiche), pas celui de la ligne de run.
    d.artistes = d.artistes.map(m => ({ idArtiste: idParFiche[m.sheet] || "", nom: m.nom, sheet: m.sheet }));
    docs.push({ chemin: "runs/" + id, donnees: d });
    docs.push({ chemin: "runs/" + id + "/contact/artistes", donnees: importContactsRunDoc_(r, telParFiche) });
  });

  Object.keys(refs.runners).forEach(nom => {
    const r = refs.runners[nom];
    const id = importIdDoc_(nom);
    docs.push({ chemin: "runners/" + id, donnees: { nom, type: r.type || "", couleur: r.couleur || "", service: r.service || "", pause: r.pause || "", plaque: r.plaque || "", modele: r.modele || "" } });
    if (r.tel) docs.push({ chemin: "contacts/runner-" + id, donnees: { tel: r.tel } });
  });

  refs.lieux.forEach(nom => {
    const id = importIdDoc_(nom);
    if (!id) return;
    docs.push({ chemin: "lieux/" + id, donnees: { nom, adresse: refs.adresses[nom] || "" } });
  });

  return {
    docs,
    anomalies,
    bilan: { artistes: artistes.length, runs: runs.length, runners: Object.keys(refs.runners).length, lieux: refs.lieux.length, documents: docs.length }
  };
}

// ---------- Compte de service et écriture ----------

function importCompteService_() {
  const brut = PropertiesService.getScriptProperties().getProperty(API_JETON_CFG.PROPRIETE_SA);
  if (!brut) throw new Error("Propriété " + API_JETON_CFG.PROPRIETE_SA + " absente : impossible d'écrire dans Firestore.");
  return JSON.parse(brut);
}

// Jeton d'accès Google pour l'API Firestore, obtenu avec le compte de service (même clé que Api_Jeton.gs).
function importJetonAcces_(sa) {
  const maintenant = Math.floor(Date.now() / 1000);
  const entree = apiBase64Url_(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." + apiBase64Url_(JSON.stringify({
    iss: sa.client_email,
    scope: IMPORT_CFG.SCOPE,
    aud: IMPORT_CFG.TOKEN_URL,
    iat: maintenant,
    exp: maintenant + 3600
  }));
  const signature = apiBase64Url_(Utilities.computeRsaSha256Signature(entree, sa.private_key), true);
  const rep = UrlFetchApp.fetch(IMPORT_CFG.TOKEN_URL, {
    method: "post",
    payload: { grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: entree + "." + signature },
    muteHttpExceptions: true
  });
  if (rep.getResponseCode() !== 200) throw new Error("Accès Firestore refusé au compte de service (code " + rep.getResponseCode() + ").");
  return JSON.parse(rep.getContentText()).access_token;
}

// Écrit les documents par lots. Chaque écriture remplace le document entier (update sans masque).
function importEcrire_(docs) {
  const sa = importCompteService_();
  const jeton = importJetonAcces_(sa);
  const base = "projects/" + sa.project_id + "/databases/(default)/documents/";
  const url = "https://firestore.googleapis.com/v1/projects/" + sa.project_id + "/databases/(default)/documents:commit";
  for (let i = 0; i < docs.length; i += IMPORT_CFG.TAILLE_LOT) {
    const lot = docs.slice(i, i + IMPORT_CFG.TAILLE_LOT).map(d => ({
      update: { name: base + d.chemin, fields: fsChamps_(d.donnees) }
    }));
    const rep = UrlFetchApp.fetch(url, {
      method: "post",
      contentType: "application/json",
      headers: { Authorization: "Bearer " + jeton },
      payload: JSON.stringify({ writes: lot }),
      muteHttpExceptions: true
    });
    if (rep.getResponseCode() !== 200) {
      throw new Error("Firestore a refusé le lot à partir du document " + (i + 1) + " (code " + rep.getResponseCode() + ") : " + rep.getContentText().slice(0, 300));
    }
  }
}

// ---------- Fonctions à lancer depuis l'éditeur Apps Script ----------

// Lecture seule : bilan et anomalies. À lancer avant tout import.
function importFirestoreApercu() {
  const plan = importPreparer_();
  const bloquantes = plan.anomalies.filter(a => a.bloquante);
  console.log("Bilan : " + JSON.stringify(plan.bilan));
  plan.anomalies.forEach(a => console.log((a.bloquante ? "BLOQUANTE" : "À relire") + " : " + a.texte));
  console.log(bloquantes.length ? bloquantes.length + " anomalie(s) bloquante(s) : l'import refusera tant qu'elles restent." : "Aucune anomalie bloquante.");
  return { bilan: plan.bilan, anomalies: plan.anomalies };
}

// Écriture dans Firestore. Refusée sans la propriété IMPORT_AUTORISE = oui, et refusée s'il reste une anomalie bloquante.
function importFirestoreExecuter() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty(IMPORT_CFG.PROPRIETE_AUTORISE) !== "oui") {
    throw new Error("Import refusé : ajoute la propriété " + IMPORT_CFG.PROPRIETE_AUTORISE + " = oui (Propriétés du script), puis supprime-la après l'import.");
  }
  const plan = importPreparer_();
  const bloquantes = plan.anomalies.filter(a => a.bloquante);
  if (bloquantes.length) {
    throw new Error("Import refusé : " + bloquantes.length + " anomalie(s) bloquante(s). Lance importFirestoreApercu pour les voir.");
  }
  importEcrire_(plan.docs);
  props.deleteProperty(IMPORT_CFG.PROPRIETE_AUTORISE);
  console.log("Import terminé : " + JSON.stringify(plan.bilan));
  return plan.bilan;
}
