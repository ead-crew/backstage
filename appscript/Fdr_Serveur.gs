/**
 * FDR ARTISTE - ACCÈS, LECTURE, ENREGISTREMENT, FICHIERS (page fdr.html).
 * Firestore « fdr/{idArtiste} » : écrit et lu seulement ici (compte de service ; les clients n'y ont aucun droit).
 * Accès artiste : lien à jeton + code à 6 chiffres envoyé séparément. Seules les empreintes sont gardées (Script Properties) :
 *   FDR_ACCES_<id> = { lien, code, limite } ; FDR_LIEN_<empreinte du lien> = id ; FDR_SESSION_<empreinte> = { id, fin, lien | equipe }.
 * Les sessions FDR sont indépendantes des comptes : elles n'ouvrent aucune action de l'équipe.
 */

const FDR_CFG = {
  LIMITE_DEFAUT: "2027-07-01",
  SESSION_HEURES: 6,
  SESSION_EQUIPE_HEURES: 2,
  FICHIERS_MAX: 5,
  TAILLE_MAX: 10 * 1024 * 1024,
  DOSSIER: "FDR artistes"
};

function fdrProps_() { return PropertiesService.getScriptProperties(); }
function fdrAujourdhui_() { return Utilities.formatDate(new Date(), "Europe/Paris", "yyyy-MM-dd"); }
function fdrChemin_(id) { return "fdr/" + encodeURIComponent(id); }
function fdrDoc_(id) { const lu = syncLireDoc_(fdrChemin_(id)); return lu ? lu.champs : {}; }
function fdrEcrire_(id, champs) {
  if (!syncEcrireLot_([{ chemin: fdrChemin_(id), champs: champs }])) throw new Error("Écriture de la FDR refusée.");
}
function fdrLireProp_(cle) {
  try { return JSON.parse(fdrProps_().getProperty(cle) || "null"); } catch (err) { return null; }
}

// ---------- Données du festival (liste blanche : aucun commentaire interne, aucun téléphone de runner) ----------

function fdrArtiste_(d, id) {
  return d.artistes.find(a => importIdDoc_(a.idArtiste || a.sheet) === id) || null;
}

function fdrFestival_(id) {
  const d = expDonnees_();
  const a = fdrArtiste_(d, id);
  if (!a) return null;
  const hotel = ((d.loges && d.loges.hotels && d.loges.hotels[a.hotel]) || [])
    .filter(p => /adresse|address|t[ée]l|check|petit.?d[ée]j/i.test(p[0])).map(p => [String(p[0]), String(p[1])]);
  const runs = d.runs.filter(r => r.statut !== DISP_CFG.STATUT_ANNULE && r.artistes.some(x => x.sheet === a.sheet))
    .sort((x, y) => (x.debutMs || 9e15) - (y.debutMs || 9e15))
    .map(r => ({ jour: r.jour || "", pu: r.pu || "", do: r.do || "", de: expLieu_(r.lieuPu), vers: expLieu_(r.lieuDo), pax: String(r.pax || "") }));
  const resp = expResponsableRuns_(d);
  const f = { nom: a.nom, festival: DISP_CFG.NOM_FESTIVAL, hotel: a.hotel || "", hotelInfos: hotel, runs: runs,
    responsable: resp ? { nom: resp.nom, tel: resp.tel ? expTelWhatsapp_(resp.tel) : "" } : null };
  ["jourShow", "stage", "loge", "show", "soundcheck", "getIn", "installation", "backstage"].forEach(k => (f[k] = String(a[k] || "")));
  return f;
}

// Plats proposés : produits REPAS de l'inventaire marqués « entree », « plat » ou « dessert » (champ fdrService).
function fdrMenu_() {
  const cache = CacheService.getScriptCache();
  const connu = cache.get("fdr_menu");
  if (connu) return JSON.parse(connu);
  const menu = syncListerDocs_("inventaire").map(d => d.champs)
    .filter(p => p.cat === "REPAS" && !p.archive && ["entree", "plat", "dessert"].indexOf(p.fdrService) !== -1)
    .map(p => ({ nom: p.nom, service: p.fdrService }))
    .sort((x, y) => x.nom.localeCompare(y.nom));
  cache.put("fdr_menu", JSON.stringify(menu), 120);
  return menu;
}

// ---------- Sessions ----------

function fdrOuvrirSession_(donnees, heures) {
  const props = fdrProps_();
  const maintenant = Date.now();
  if (!CacheService.getScriptCache().get("fdr_purge")) {
    CacheService.getScriptCache().put("fdr_purge", "1", 600);
    const toutes = props.getProperties();
    Object.keys(toutes).forEach(k => {
      if (k.indexOf("FDR_SESSION_") !== 0) return;
      try { if (JSON.parse(toutes[k]).fin > maintenant) return; } catch (err) { /* abîmée */ }
      props.deleteProperty(k);
    });
  }
  const jeton = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "");
  props.setProperty("FDR_SESSION_" + apiHash_(jeton), JSON.stringify(Object.assign({ fin: maintenant + heures * 3600000 }, donnees)));
  return jeton;
}

function fdrSession_(jeton) {
  if (!jeton) return null;
  const s = fdrLireProp_("FDR_SESSION_" + apiHash_(jeton));
  if (!s || s.fin < Date.now()) return null;
  if (!s.equipe) {
    const acces = fdrLireProp_("FDR_ACCES_" + s.id);
    if (!acces || acces.lien !== s.lien) return null; // accès révoqué ou renouvelé
    s.limite = acces.limite;
    s.lecture = fdrLimiteDepassee_(acces.limite, fdrAujourdhui_());
  }
  return s;
}

function fdrOuvrir_(p) {
  const cache = CacheService.getScriptCache();
  const props = fdrProps_();
  const lien = String(p.lien || "").trim();
  const echecs = Number(cache.get("fdr_echecs") || 0);
  if (echecs >= 60) return { ok: false, message: "Trop d'essais. Réessayez dans quelques minutes. / Too many attempts." };
  const invalide = () => {
    cache.put("fdr_echecs", String(echecs + 1), 600);
    return { ok: false, message: "Lien ou code incorrect. / Wrong link or code." };
  };
  if (!/^[\w-]{32,128}$/.test(lien)) return invalide();
  const id = props.getProperty("FDR_LIEN_" + apiHash_(lien));
  const acces = id && fdrLireProp_("FDR_ACCES_" + id);
  if (!acces || acces.lien !== apiHash_(lien)) return invalide();
  const cle = "fdr_" + id;
  const restant = apiBlocRestantMs_(props, cache, cle, true);
  if (restant > 0) return { ok: false, message: "Trop d'essais, réessayez dans " + apiDureeTexte_(restant) + ". / Too many attempts." };
  if (!apiEgal_(apiHashCode_(apiNormaliserCode_(p.code)), acces.code)) {
    apiBlocEchec_(props, cache, cle, true);
    return invalide();
  }
  apiBlocEffacer_(props, cache, cle);
  const doc = fdrDoc_(id);
  if (!doc.ouvertLe) fdrEcrire_(id, { ouvertLe: new Date().toISOString() });
  return { ok: true, session: fdrOuvrirSession_({ id: id, lien: acces.lien }, FDR_CFG.SESSION_HEURES) };
}

// Exécute une action d'une page FDR avec la session vérifiée. L'identifiant vient toujours de la session.
function fdrAvecSession_(req, ecriture, fn) {
  const s = fdrSession_(req.token);
  if (!s) return { ok: false, auth: false, message: "Session expirée, ressaisissez le code. / Session expired." };
  if (apiLimiteAtteinte_(req.token)) return { ok: false, message: "Trop de requêtes, patientez une minute. / Too many requests." };
  if (secoursEtat_().actif) return { ok: false, message: "Service momentanément indisponible. / Temporarily unavailable." };
  if (ecriture && s.lecture) return { ok: false, message: "Date limite dépassée : FDR en lecture seule. / Deadline passed: read only." };
  return fn(s, req.params || {});
}

// ---------- Lecture et enregistrement ----------

function fdrContenuPage_(s) {
  const festival = fdrFestival_(s.id);
  if (!festival) return { ok: false, message: "Fiche artiste introuvable. Contactez le festival. / Artist sheet not found." };
  const doc = fdrDoc_(s.id);
  const schema = fdrSchemaPour_(festival.soundcheck);
  const sections = {};
  schema.forEach(sec => {
    const x = doc["s_" + sec.cle] || {};
    sections[sec.cle] = { valeurs: x.v || {}, rev: x.rev || 0 };
  });
  return {
    ok: true, festival: festival, schema: schema, sections: sections, menu: fdrMenu_(), fichiers: doc.fichiers || [],
    envoyeLe: doc.envoyeLe || "", limite: s.limite || "", lecture: !!s.lecture, equipe: !!s.equipe
  };
}

function fdrEnregistrer_(s, p) {
  const festival = fdrFestival_(s.id);
  const section = festival && fdrSchemaPour_(festival.soundcheck).find(x => x.cle === p.section);
  if (!section) return { ok: false, message: "Section inconnue." };
  const valeurs = fdrValider_(section, p.valeurs);
  const nom = "s_" + section.cle;
  const calc = syncEssayer_(fdrChemin_(s.id), actuel => {
    const ancien = (actuel && actuel[nom]) || { v: {}, rev: 0 };
    if (!p.forcer && Number(p.rev) !== ancien.rev) return { rien: true, conflit: ancien };
    // Un champ masqué (soundcheck déjà fixé) garde la valeur déjà saisie.
    const v = Object.assign({}, ancien.v, valeurs);
    if (JSON.stringify(v) === JSON.stringify(ancien.v)) return { rien: true, rev: ancien.rev };
    const champs = {};
    champs[nom] = { v: v, rev: ancien.rev + 1, majLe: new Date().toISOString(), majPar: s.equipe || "artiste" };
    return { champs: champs, rev: ancien.rev + 1 };
  });
  if (calc.conflit) return { ok: false, conflit: true, valeurs: calc.conflit.v, rev: calc.conflit.rev, message: "Modifié ailleurs. / Changed elsewhere." };
  return { ok: true, rev: calc.rev };
}

function fdrEnvoyer_(s) {
  if (s.equipe) return { ok: false, message: "Seul l'artiste valide sa FDR." };
  const le = new Date().toISOString();
  fdrEcrire_(s.id, { envoyeLe: le });
  try {
    const noms = apiNomsParRole_("creation-rider").concat(apiNomsParRole_("admin"));
    const festival = fdrFestival_(s.id);
    if (noms.length && festival) apiEnvoyerPush_(noms.filter((n, i) => noms.indexOf(n) === i), "📋 FDR reçue", festival.nom);
  } catch (err) {
    console.error("Notification FDR : " + err.message);
  }
  return { ok: true, envoyeLe: le };
}

// ---------- Fichiers (dossier Drive privé, jamais partagé par lien) ----------

function fdrDossier_(id) {
  const props = fdrProps_();
  let racine = null;
  const connu = props.getProperty("FDR_DOSSIER_ID");
  if (connu) { try { racine = DriveApp.getFolderById(connu); } catch (err) { racine = null; } }
  if (!racine) {
    const parents = DriveApp.getFileById(dispSs_().getId()).getParents();
    racine = (parents.hasNext() ? parents.next() : DriveApp.getRootFolder()).createFolder(FDR_CFG.DOSSIER);
    props.setProperty("FDR_DOSSIER_ID", racine.getId());
  }
  const sous = racine.getFoldersByName(id);
  return sous.hasNext() ? sous.next() : racine.createFolder(id);
}

// Type reconnu à partir des premiers octets (l'extension ou le type annoncé ne suffisent pas).
function fdrTypeFichier_(octets, nom) {
  const debut = octets.slice(0, 4).map(o => ("0" + (o & 255).toString(16)).slice(-2)).join("");
  if (debut === "25504446") return { ext: "pdf", mime: "application/pdf" };
  if (debut === "89504e47") return { ext: "png", mime: "image/png" };
  if (debut.indexOf("ffd8ff") === 0) return { ext: "jpg", mime: "image/jpeg" };
  if (debut === "504b0304" && /\.docx$/i.test(nom)) return { ext: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
  return null;
}

function fdrFichierAjouter_(s, p) {
  if (String(p.base64 || "").length > FDR_CFG.TAILLE_MAX * 1.4) return { ok: false, message: "Fichier trop lourd (10 Mo maximum). / File too large." };
  const octets = Utilities.base64Decode(String(p.base64 || ""));
  if (!octets.length || octets.length > FDR_CFG.TAILLE_MAX) return { ok: false, message: "Fichier vide ou trop lourd (10 Mo maximum). / Empty or too large." };
  const nom = String(p.nom || "fichier").replace(/[\\\/\x00-\x1f]/g, "-").slice(-100);
  const type = fdrTypeFichier_(octets, nom);
  if (!type) return { ok: false, message: "Formats acceptés : PDF, JPG, PNG, DOCX." };
  return dispAvecVerrou_(() => {
    const fichiers = fdrDoc_(s.id).fichiers || [];
    if (fichiers.length >= FDR_CFG.FICHIERS_MAX) return { ok: false, message: "5 fichiers maximum. / 5 files max." };
    const f = fdrDossier_(s.id).createFile(Utilities.newBlob(octets, type.mime, nom));
    fichiers.push({ id: f.getId(), nom: nom, taille: octets.length, mime: type.mime, le: new Date().toISOString() });
    fdrEcrire_(s.id, { fichiers: fichiers });
    return { ok: true, fichiers: fichiers };
  });
}

// Seuls les fichiers listés dans la FDR de la session sont accessibles (jamais un identifiant Drive libre).
function fdrFichierLire_(s, p) {
  const f = (fdrDoc_(s.id).fichiers || []).find(x => x.id === p.fichier);
  if (!f) return { ok: false, message: "Fichier introuvable." };
  return { ok: true, nom: f.nom, mime: f.mime, base64: Utilities.base64Encode(DriveApp.getFileById(f.id).getBlob().getBytes()) };
}

function fdrFichierSupprimer_(s, p) {
  return dispAvecVerrou_(() => {
    const fichiers = fdrDoc_(s.id).fichiers || [];
    const f = fichiers.find(x => x.id === p.fichier);
    if (!f) return { ok: false, message: "Fichier introuvable." };
    DriveApp.getFileById(f.id).setTrashed(true);
    const reste = fichiers.filter(x => x !== f);
    fdrEcrire_(s.id, { fichiers: reste });
    return { ok: true, fichiers: reste };
  });
}

// ---------- Côté équipe (capacité « fdrGestion ») ----------

function fdrSuivi_(id, doc) {
  const acces = fdrLireProp_("FDR_ACCES_" + id);
  const vu = doc.vuLe || "";
  const modifiees = [];
  let rempli = false, apresEnvoi = false;
  fdrSchema_().forEach(sec => {
    const x = doc["s_" + sec.cle];
    if (!x) return;
    rempli = true;
    if (x.majPar === "artiste" && x.majLe > vu) modifiees.push(sec.fr);
    if (x.majPar === "artiste" && doc.envoyeLe && x.majLe > doc.envoyeLe) apresEnvoi = true;
  });
  const statut = doc.envoyeLe ? (apresEnvoi ? "modifiee" : "envoyee") : rempli ? "en_cours" : doc.ouvertLe ? "ouverte" : acces ? "attente" : "aucune";
  return { id: id, statut: statut, acces: !!acces, limite: acces ? acces.limite : "", modifiees: modifiees, envoyeLe: doc.envoyeLe || "" };
}

function fdrIdDemande_(p) {
  const id = importIdDoc_(p.idArtiste);
  return id && fdrArtiste_(expDonnees_(), id) ? id : "";
}

function fdrEquipeStatut_(p) {
  const id = fdrIdDemande_(p);
  if (!id) return { ok: false, message: "Artiste inconnu." };
  const doc = fdrDoc_(id);
  const res = fdrSuivi_(id, doc);
  const a = fdrArtiste_(expDonnees_(), id);
  const demande = Number(((doc.s_technique || {}).v || {}).soundcheck_min) || 0;
  const prevu = fdrDureeCreneau_(a.soundcheck);
  res.soundcheckDemande = demande;
  res.soundcheckAlerte = demande && prevu && prevu < demande ? "Créneau de " + prevu + " min, " + demande + " min demandées." : "";
  res.fichiers = (doc.fichiers || []).length;
  return { ok: true, suivi: res };
}

function fdrEquipeResume_() {
  const docs = {};
  syncListerDocs_("fdr").forEach(d => (docs[decodeURIComponent(d.id)] = d.champs));
  const liste = expDonnees_().artistes.map(a => {
    const id = importIdDoc_(a.idArtiste || a.sheet);
    return Object.assign(fdrSuivi_(id, docs[id] || {}), { nom: a.nom });
  });
  return { ok: true, liste: liste };
}

function fdrRevoquer_(id) {
  const props = fdrProps_();
  const acces = fdrLireProp_("FDR_ACCES_" + id);
  if (acces) props.deleteProperty("FDR_LIEN_" + acces.lien);
  props.deleteProperty("FDR_ACCES_" + id);
  props.deleteProperty("API_BLOC_fdr_" + id);
}

// Nouveau lien et nouveau code (les anciens ne marchent plus). Renvoyés une seule fois.
function fdrEquipeAcces_(p) {
  const id = fdrIdDemande_(p);
  if (!id) return { ok: false, message: "Artiste inconnu." };
  const limite = /^\d{4}-\d{2}-\d{2}$/.test(p.limite) ? p.limite : FDR_CFG.LIMITE_DEFAUT;
  return dispAvecVerrou_(() => {
    fdrRevoquer_(id);
    const lien = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "");
    const code = apiTirer_(6, "0123456789");
    fdrProps_().setProperty("FDR_ACCES_" + id, JSON.stringify({ lien: apiHash_(lien), code: apiHashCode_(code), limite: limite }));
    fdrProps_().setProperty("FDR_LIEN_" + apiHash_(lien), id);
    return { ok: true, lien: lien, code: code, limite: limite };
  });
}

function fdrEquipeRevoquer_(p) {
  const id = importIdDoc_(p.idArtiste);
  if (!id) return { ok: false, message: "Artiste inconnu." };
  return dispAvecVerrou_(() => { fdrRevoquer_(id); return { ok: true }; });
}

function fdrEquipeLimite_(p) {
  const id = importIdDoc_(p.idArtiste);
  const acces = id && fdrLireProp_("FDR_ACCES_" + id);
  if (!acces || !/^\d{4}-\d{2}-\d{2}$/.test(p.limite)) return { ok: false, message: "Crée d'abord l'accès, puis choisis une date." };
  acces.limite = p.limite;
  fdrProps_().setProperty("FDR_ACCES_" + id, JSON.stringify(acces));
  return { ok: true };
}

// Ouvre la page FDR au nom de l'équipe (saisie à la place de l'artiste, PDF, Word, fichiers) et marque la FDR comme lue.
function fdrEquipeSession_(user, p) {
  const id = fdrIdDemande_(p);
  if (!id) return { ok: false, message: "Artiste inconnu." };
  fdrEcrire_(id, { vuLe: new Date().toISOString() });
  return { ok: true, session: fdrOuvrirSession_({ id: id, equipe: user.nom }, FDR_CFG.SESSION_EQUIPE_HEURES) };
}

// Effacement définitif : réponses, fichiers (corbeille Drive) et accès.
function fdrEquipeEffacer_(p) {
  const id = importIdDoc_(p.idArtiste);
  if (!id) return { ok: false, message: "Artiste inconnu." };
  return dispAvecVerrou_(() => {
    if ((fdrDoc_(id).fichiers || []).length) fdrDossier_(id).setTrashed(true);
    fdrRevoquer_(id);
    syncEcrireLot_([{ chemin: fdrChemin_(id), supprimer: true }]);
    return { ok: true };
  });
}
