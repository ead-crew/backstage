/**
 * SYNCHRO SHEETS <-> FIRESTORE (lot 1, 2027) : règles pures, sans SpreadsheetApp ni Firestore.
 * Chargé tel quel par firebase/tests/sync_logique.test.mjs ; les appels aux services Google sont dans Sync_Serveur.gs.
 *
 * Règle de base : une modification faite dans la fiche part dans Firestore, sauf si l'appli a changé le même champ
 * après la dernière écriture dans la fiche (« conflit ») : l'appli gagne, la cellule reprend la valeur de l'appli.
 * Un document est « en attente » tant que l'appli a une modification qui n'est pas encore écrite dans la fiche.
 */

const SYNC_CFG = {
  // Champs d'un run éditables dans la fiche. Le statut est en lecture seule dans la fiche (il se change dans l'appli).
  RUN_CHAMPS: ["sens", "pu", "lieuPu", "do", "lieuDo", "pax", "runner", "commentaire", "jour"],
  // Champs d'une ligne de produit (colonnes A:E de la fiche).
  PRODUIT_CHAMPS: ["cat", "produit", "qte", "com", "fait"],
  // File d'attente des modifications des fiches : une propriété de script par élément (pas de lecture-modification-
  // écriture partagée, donc pas de verrou). « SYNCQ_P|fiche » : produits de la fiche. « SYNCQ_R|fiche|ligne » : un run.
  Q_PRODUITS: "SYNCQ_P|",
  Q_RUNS: "SYNCQ_R|"
};

// Date, texte ISO ou horodatage Firestore -> millisecondes. Vide ou illisible -> 0.
function syncMs_(v) {
  if (v === null || v === undefined || v === "") return 0;
  const t = v instanceof Date ? v.getTime() : Date.parse(String(v));
  return isNaN(t) ? 0 : t;
}

// Valeur comparable : texte sans espaces au bord, booléens en « true » / « false ».
function syncTexte_(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "true" : "false";
  return String(v).trim();
}

// Valeur REST Firestore -> valeur JavaScript. Les dates restent des Date pour être réécrites comme timestamp.
function syncDecode_(v) {
  if (!v || typeof v !== "object") return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return Number(v.doubleValue);
  if ("booleanValue" in v) return v.booleanValue;
  if ("timestampValue" in v) return new Date(v.timestampValue);
  if ("arrayValue" in v) return ((v.arrayValue && v.arrayValue.values) || []).map(syncDecode_);
  if ("mapValue" in v) return syncDecodeChamps_((v.mapValue && v.mapValue.fields) || {});
  return null;
}

function syncDecodeChamps_(champs) {
  const res = {};
  Object.keys(champs || {}).forEach(k => (res[k] = syncDecode_(champs[k])));
  return res;
}

// Un document est en attente si l'appli l'a marqué pour la fiche, ou si un de ses champs a changé dans l'appli
// après la dernière écriture dans la fiche.
function syncEnAttente_(doc, sheetSyncMs) {
  if (!doc) return false;
  if (doc.aSynchroniserSheet === true) return true;
  const maj = doc.champsMaj || {};
  return Object.keys(maj).some(f => syncMs_(maj[f]) > syncMs_(sheetSyncMs));
}

// Arbitrage champ par champ entre la fiche (saisi) et Firestore (actuel).
// aEcrire : champs à reporter dans Firestore. conflits : champs que l'appli a changés depuis la dernière écriture
// dans la fiche : l'appli gagne, ces champs ne sont pas reportés.
function syncArbitrer_(actuel, saisi, champs, champsMaj, sheetSyncMs) {
  const res = { aEcrire: {}, conflits: [] };
  const base = syncMs_(sheetSyncMs);
  const avant = actuel || {};
  champs.forEach(f => {
    if (!(f in saisi)) return;
    if (syncTexte_(saisi[f]) === syncTexte_(avant[f])) return;
    if (syncMs_((champsMaj || {})[f]) > base) res.conflits.push(f);
    else res.aEcrire[f] = saisi[f];
  });
  return res;
}

// Produit saisi dans la fiche -> produit Firestore (premier enregistrement, sans historique de synchro).
function syncProduitNouveau_(s) {
  return { id: s.id, cat: s.cat, produit: s.produit, qte: s.qte, com: s.com, fait: s.fait === true };
}

// Fusion des produits d'une fiche avec ceux de Firestore, par identifiant stable.
// docProduits : produits Firestore. saisis : lignes valides de la fiche (avec identifiant).
// ignores : identifiants de lignes invalides : elles ne bougent pas.
// Renvoie : produits (liste finale), conflits [{id, champs}], supprimes [id], aPousser [id] (à réécrire dans la fiche).
function syncFusionnerProduits_(docProduits, saisis, ignores, sheetSyncMs) {
  const res = { produits: [], conflits: [], supprimes: [], aPousser: [] };
  const parId = {};
  saisis.forEach(s => { if (s.id) parId[s.id] = s; });
  const vus = {};
  (docProduits || []).forEach(p => {
    vus[p.id] = true;
    if ((ignores || []).indexOf(p.id) !== -1) { res.produits.push(p); return; }
    const s = parId[p.id];
    if (!s) {
      // Absent de la fiche : supprimé dans la fiche, sauf si l'appli l'a changé et que la fiche ne l'a pas encore reçu.
      if (syncEnAttente_(p, sheetSyncMs)) { res.produits.push(p); res.aPousser.push(p.id); }
      else res.supprimes.push(p.id);
      return;
    }
    const arb = syncArbitrer_(p, s, SYNC_CFG.PRODUIT_CHAMPS, p.champsMaj, sheetSyncMs);
    if (arb.conflits.length) {
      res.conflits.push({ id: p.id, champs: arb.conflits });
      res.aPousser.push(p.id);
    }
    res.produits.push(Object.assign({}, p, arb.aEcrire));
  });
  saisis.forEach(s => {
    if (s.id && !vus[s.id]) res.produits.push(syncProduitNouveau_(s));
  });
  return res;
}

// Runs de Firestore qui ne sont plus dans une fiche (ligne effacée en entier, identifiant compris).
// docs : [{ id, champs }] (collection runs). clesFiche : identifiants et groupes présents dans la fiche.
// Ne retient pas les runs en attente d'écriture dans la fiche (créés dans l'appli, pas encore reçus).
function syncRunsDisparus_(nomFiche, docs, clesFiche) {
  const presentes = {};
  (clesFiche || []).forEach(c => (presentes[c] = true));
  return (docs || []).filter(d => {
    const c = d.champs || {};
    if (c.aSynchroniserSheet === true) return false;
    if (!(c.artistes || []).some(a => a.sheet === nomFiche)) return false;
    return !presentes[d.id];
  }).map(d => d.id);
}

// Produits supprimés dans la fiche : produits Firestore dont l'identifiant est dans la liste des supprimés.
function syncProduitsASupprimer_(docProduits, supprimes) {
  return (docProduits || []).filter(p => (supprimes || []).indexOf(p.id) !== -1);
}

// Identifiant stable d'une ligne de produit : {idArtiste}-P001, P002… Le plus grand numéro existant + 1.
function syncNouvelIdProduit_(idArtiste, existants) {
  const prefixe = idArtiste + "-P";
  let max = 0;
  (existants || []).forEach(id => {
    const t = String(id || "");
    if (t.indexOf(prefixe) === 0) max = Math.max(max, parseInt(t.slice(prefixe.length), 10) || 0);
  });
  return prefixe + String(max + 1).padStart(3, "0");
}

// Valeurs d'un run validées (dispValiderChamps_) -> champs du document Firestore éditables dans la fiche.
// jour : jour effectif du pick-up (jour forcé ou règle automatique).
function syncChampsRun_(valides, jour) {
  return {
    sens: valides.sens,
    pu: valides.pu,
    lieuPu: valides.lieuPu,
    do: valides.do,
    lieuDo: valides.lieuDo,
    pax: syncTexte_(valides.pax),
    runner: valides.runner,
    commentaire: valides.commentaire,
    jour: jour || ""
  };
}

// Run reconstruit depuis les fiches (dispRegrouper_) -> document Firestore runs/{id}, sans date ni champs de synchro.
// idParFiche : nom de fiche -> identifiant de l'artiste.
function syncDocRun_(r, idParFiche) {
  const s = String(r.sens || "").toLowerCase();
  return {
    id: r.key,
    groupe: r.groupe || "",
    zone: (s.indexOf("dép") === 0 || s.indexOf("dep") === 0) ? "dep" : "arr",
    sens: r.sens || "",
    jour: r.jour || "",
    pu: r.pu || "",
    do: r.do || "",
    lieuPu: r.lieuPu || "",
    lieuDo: r.lieuDo || "",
    pax: syncTexte_(r.paxTexte),
    statut: r.statut || "",
    runner: r.runner || "",
    commentaire: r.commentaire || "",
    artistes: (r.artistes || []).map(m => ({ idArtiste: (idParFiche || {})[m.sheet] || "", nom: m.nom || "", sheet: m.sheet || "" })),
    incoherent: r.incoherent === true
  };
}

// ==========================================
// FILE D'ATTENTE ET COMPARAISONS (pures)
// ==========================================

function syncCleProduits_(nomFiche) {
  return SYNC_CFG.Q_PRODUITS + nomFiche;
}

function syncCleRun_(nomFiche, ligne) {
  return SYNC_CFG.Q_RUNS + nomFiche + "|" + ligne;
}

// Valeur d'un élément de la file : « horodatage » (dernière modification) ou « horodatage|nombre d'échecs ».
function syncValeurFile_(valeur) {
  const morceaux = String(valeur === undefined || valeur === null ? "" : valeur).split("|");
  return { horodatage: morceaux[0], echecs: Number(morceaux[1]) || 0 };
}

// Propriétés de script -> file d'attente : produits (noms de fiches), runs (fiche -> lignes triées),
// valeurs (clé de propriété -> valeur lue, pour n'acquitter que ce qui n'a pas été modifié depuis), nb d'éléments.
function syncFileDepuisProprietes_(props) {
  const file = { produits: [], runs: {}, valeurs: {}, nb: 0 };
  Object.keys(props || {}).forEach(k => {
    if (k.indexOf(SYNC_CFG.Q_PRODUITS) === 0) {
      file.produits.push(k.slice(SYNC_CFG.Q_PRODUITS.length));
    } else if (k.indexOf(SYNC_CFG.Q_RUNS) === 0) {
      const reste = k.slice(SYNC_CFG.Q_RUNS.length);
      const i = reste.lastIndexOf("|");
      const ligne = Number(reste.slice(i + 1));
      if (i < 1 || !ligne) return;
      const nom = reste.slice(0, i);
      (file.runs[nom] = file.runs[nom] || []).push(ligne);
    } else {
      return;
    }
    file.valeurs[k] = String(props[k]);
    file.nb++;
  });
  Object.keys(file.runs).forEach(n => file.runs[n].sort((a, b) => a - b));
  return file;
}

// Quantités égales : « 1,5 » et 1.5 sont la même quantité (la fiche affiche une virgule).
function syncQteEgale_(a, b) {
  const ta = syncTexte_(a), tb = syncTexte_(b);
  if (ta === tb) return true;
  if (ta === "" || tb === "") return false;
  const na = Number(ta.replace(",", ".")), nb = Number(tb.replace(",", "."));
  return !isNaN(na) && !isNaN(nb) && na === nb;
}

// Le run de la fiche et celui de Firestore sont identiques : rien à écrire dans Firestore ni à réécrire dans la fiche.
// arb : résultat de syncArbitrer_. statutFiche : statut affiché dans la fiche. artistesFiche : artistes du run d'après les fiches.
function syncRunInchange_(actuel, arb, statutFiche, artistesFiche) {
  if (!actuel || actuel.aSynchroniserSheet === true) return false;
  if (Object.keys(arb.aEcrire).length || arb.conflits.length) return false;
  // Le statut appartient à l'appli : s'il diffère, la fiche doit être remise à jour (un statut vide dans Firestore ne compte pas).
  const sa = syncTexte_(actuel.statut);
  if (sa && sa !== syncTexte_(statutFiche)) return false;
  const cle = liste => (liste || []).map(a => [a.idArtiste, a.sheet, a.nom].join("|")).sort().join(";");
  return cle(actuel.artistes) === cle(artistesFiche);
}
