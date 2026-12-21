/**
 * PROTOTYPE 2027 - MOTEUR DE LA TABLE RUNS
 * Lecture de RUNS + référentiels, calcul des dates absolues, alertes, conflits et suggestions,
 * puis écriture des seules colonnes calculées (N:R).
 * La partie analyse (runsAnalyser_) est pure : aucune lecture/écriture Sheets.
 */

// ==========================================
// POINTS D'ENTRÉE
// ==========================================

function runsRecalculer(force) {
  const lock = LockService.getDocumentLock();
  if (!lock.tryLock(20000)) {
    console.warn("runsRecalculer : verrou occupé, recalcul ignoré");
    return;
  }
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(RUNS_CFG.SHEET);
    if (!sheet) return;

    const n = sheet.getLastRow() - 1;
    if (n < 1) return;

    const range = sheet.getRange(2, 1, n, RUNS_NB_COLS_SAISIE);
    const values = range.getValues();
    const display = range.getDisplayValues();

    const empreinte = runsEmpreinte_(display);
    const cache = CacheService.getDocumentCache();
    if (force !== true && cache.get("runs_empreinte") === empreinte) return;

    const refs = runsChargerReferentiels_(ss);
    const runs = runsLireLignes_(values, display, refs);

    runsAppliquerCorrections_(sheet, runs, refs);
    runsAnalyser_(runs, refs);

    const sortie = runs.map(r => r ? [
      r.idArtiste || "",
      r.debut || "",
      r.fin || "",
      r.alertes.join("\n"),
      r.suggestion || ""
    ] : ["", "", "", "", ""]);
    sheet.getRange(2, RUNS_COL.ID_ARTISTE, n, RUNS_NB_COLS_CALCULEES).setValues(sortie);

    cache.put("runs_empreinte", runsEmpreinte_(sheet.getRange(2, 1, n, RUNS_NB_COLS_SAISIE).getDisplayValues()), 21600);
  } finally {
    lock.releaseLock();
  }
}

function runsOnEdit(e) {
  if (!e || !e.range) return;
  const sheet = e.range.getSheet();
  if (sheet.getName() !== RUNS_CFG.SHEET) return;

  const r1 = e.range.getRow();
  const r2 = e.range.getLastRow();
  const c1 = e.range.getColumn();
  if (r2 < 2 || c1 > RUNS_NB_COLS_SAISIE) return;

  const debut = Math.max(r1, 2);
  const maintenant = new Date();
  const horodatage = [];
  for (let r = debut; r <= r2; r++) horodatage.push([maintenant]);
  sheet.getRange(debut, RUNS_COL.MODIF, horodatage.length, 1).setValues(horodatage);

  runsRecalculer(true);
}

function runsOnChange(e) {
  // AppSheet ne déclenche pas onEdit : on recalcule sur onChange, l'empreinte évite le travail inutile.
  if (e && e.changeType && ["EDIT", "INSERT_ROW", "REMOVE_ROW", "OTHER"].indexOf(e.changeType) === -1) return;
  runsRecalculer(false);
}

// ==========================================
// LECTURE
// ==========================================

function runsChargerReferentiels_(ss) {
  const refs = {
    tz: ss.getSpreadsheetTimeZone(),
    artistes: {},
    runners: {},
    trajets: {},
    indispos: []
  };

  const liste = ss.getSheetByName(RUNS_CFG.SHEET_LISTE_ARTISTES);
  if (liste && liste.getLastRow() > 1) {
    liste.getRange(2, 1, liste.getLastRow() - 1, 2).getValues().forEach(([id, nom]) => {
      if (nom) refs.artistes[String(nom).trim()] = String(id).trim();
    });
  }

  const runners = ss.getSheetByName(RUNS_CFG.SHEET_RUNNERS);
  if (runners && runners.getLastRow() > 1) {
    runners.getRange(2, 1, runners.getLastRow() - 1, 5).getValues().forEach(([nom, type, places, couleur, tel]) => {
      if (!nom) return;
      refs.runners[String(nom).trim()] = {
        nom: String(nom).trim(),
        type: String(type).trim(),
        places: Number(places) || 0,
        couleur: String(couleur || "#cccccc").trim(),
        tel: String(tel || "").trim()
      };
    });
  }

  const trajets = ss.getSheetByName(RUNS_CFG.SHEET_TRAJETS);
  if (trajets && trajets.getLastRow() > 1 && trajets.getLastColumn() > 1) {
    const m = trajets.getDataRange().getValues();
    const vers = m[0].map(v => String(v).trim());
    for (let i = 1; i < m.length; i++) {
      const de = String(m[i][0]).trim();
      if (!de) continue;
      refs.trajets[de] = {};
      for (let j = 1; j < vers.length; j++) {
        const minutes = Number(m[i][j]);
        if (vers[j] && minutes > 0) refs.trajets[de][vers[j]] = minutes;
      }
    }
  }

  const indispos = ss.getSheetByName(RUNS_CFG.SHEET_INDISPOS);
  if (indispos && indispos.getLastRow() > 1) {
    const rg = indispos.getRange(2, 1, indispos.getLastRow() - 1, 5);
    const vals = rg.getValues();
    const disp = rg.getDisplayValues();
    vals.forEach((row, i) => {
      const runner = String(row[0]).trim();
      const date = row[1] instanceof Date ? row[1] : null;
      const de = runsParseHeure_(disp[i][2]);
      const a = runsParseHeure_(disp[i][3]);
      if (!runner || !date || de === null || a === null) return;
      const debut = runsCombiner_(date, de);
      const fin = runsCombiner_(date, a <= de ? a + 1440 : a);
      refs.indispos.push({ runner, debut, fin, motif: String(row[4] || "").trim() });
    });
  }

  return refs;
}

function runsLireLignes_(values, display, refs) {
  return values.map((row, i) => {
    const d = display[i];
    const artiste = String(row[RUNS_COL.ARTISTE - 1]).trim();
    const aDuContenu = d.slice(1, RUNS_NB_COLS_SAISIE).some(v => String(v).trim() !== "");
    if (!aDuContenu) return null;

    const dateBrute = row[RUNS_COL.DATE - 1];
    return {
      ligne: i + 2,
      id: String(row[RUNS_COL.ID - 1]).trim(),
      artiste: artiste,
      idArtiste: refs.artistes[artiste] || "",
      sens: String(row[RUNS_COL.SENS - 1]).trim(),
      date: dateBrute instanceof Date ? dateBrute : null,
      puMin: runsParseHeure_(d[RUNS_COL.PU - 1]),
      doMin: runsParseHeure_(d[RUNS_COL.DO - 1]),
      lieuPu: String(row[RUNS_COL.LIEU_PU - 1]).trim(),
      lieuDo: String(row[RUNS_COL.LIEU_DO - 1]).trim(),
      pax: Number(row[RUNS_COL.PAX - 1]) || 0,
      runner: String(row[RUNS_COL.RUNNER - 1]).trim(),
      statut: String(row[RUNS_COL.STATUT - 1]).trim(),
      debut: null,
      fin: null,
      alertes: [],
      suggestion: ""
    };
  });
}

// IDs manquants + heure de drop-off estimée quand elle est vide.
function runsAppliquerCorrections_(sheet, runs, refs) {
  let max = 0;
  runs.forEach(r => {
    const m = r && r.id.match(/^RUN-(\d+)$/);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  });

  runs.forEach(r => {
    if (!r) return;
    if (!r.id && r.artiste) {
      max++;
      r.id = "RUN-" + String(max).padStart(4, "0");
      sheet.getRange(r.ligne, RUNS_COL.ID).setValue(r.id);
    }
    if (r.puMin !== null && r.doMin === null && r.lieuPu && r.lieuDo) {
      r.doMin = (r.puMin + runsTrajet_(refs, r.lieuPu, r.lieuDo)) % 1440;
      sheet.getRange(r.ligne, RUNS_COL.DO).setValue(runsFormatHeure_(r.doMin))
        .setNote("Heure estimée automatiquement depuis _Trajets. Écrase-la si tu as l'heure réelle.");
    }
  });
}

// ==========================================
// ANALYSE (PURE)
// ==========================================

function runsAnalyser_(runs, refs) {
  const actifs = [];

  runs.forEach(r => {
    if (!r) return;
    if (r.date && r.puMin !== null) {
      r.debut = runsCombiner_(r.date, r.puMin);
      if (r.doMin !== null) {
        r.fin = runsCombiner_(r.date, r.doMin < r.puMin ? r.doMin + 1440 : r.doMin);
      }
    }

    const annule = r.statut === RUNS_CFG.STATUT_ANNULE;
    if (annule) return;

    if (!r.artiste) r.alertes.push("⚠️ Artiste manquant");
    else if (!r.idArtiste) r.alertes.push("⚠️ Artiste absent de _Liste_Artistes");
    if (!r.date) r.alertes.push("⚠️ Date manquante");
    if (r.puMin === null) r.alertes.push("⚠️ Heure pick-up manquante");
    else if (r.doMin === null) r.alertes.push("⚠️ Heure drop-off manquante (conflits non vérifiés)");
    if (!r.lieuPu || !r.lieuDo) r.alertes.push("⚠️ Lieu manquant");

    const infoRunner = refs.runners[r.runner];
    if (!r.runner || r.runner === RUNS_CFG.RUNNER_A_ATTRIBUER) {
      r.alertes.push("🔴 Runner à attribuer");
    } else if (!infoRunner) {
      r.alertes.push("⚠️ Runner inconnu : " + r.runner + " (ajoute-le dans _Runners)");
    } else if (infoRunner.places && r.pax > infoRunner.places) {
      r.alertes.push("⚠️ " + r.pax + " pax pour " + infoRunner.places + " places");
      r.aRevoir = true;
    }

    if (r.debut && r.fin) actifs.push(r);
  });

  const parRunner = {};
  actifs.forEach(r => {
    const info = refs.runners[r.runner];
    if (!info || info.type !== "Runner") return;
    (parRunner[r.runner] = parRunner[r.runner] || []).push(r);
  });

  Object.keys(parRunner).forEach(nom => {
    const liste = parRunner[nom];
    for (let i = 0; i < liste.length; i++) {
      for (let j = i + 1; j < liste.length; j++) {
        const a = liste[i], b = liste[j];
        if (!runsIncompatibles_(a, b, refs)) continue;
        a.conflit = b.conflit = true;
        a.alertes.push(runsMessageConflit_(b, a, refs));
        b.alertes.push(runsMessageConflit_(a, b, refs));
      }
    }
  });

  actifs.forEach(r => {
    runsIndisposDe_(refs, r.runner, r).forEach(ind => {
      r.conflit = true;
      r.alertes.push("⚠️ " + r.runner + " indisponible " + runsFormatDate_(ind.debut) + "→" +
        runsFormatHeure_(ind.fin.getHours() * 60 + ind.fin.getMinutes()) + (ind.motif ? " (" + ind.motif + ")" : ""));
    });
  });

  const internes = Object.keys(refs.runners).filter(n => refs.runners[n].type === "Runner");
  actifs.forEach(r => {
    const aAttribuer = !r.runner || r.runner === RUNS_CFG.RUNNER_A_ATTRIBUER;
    if (aAttribuer || r.conflit || r.aRevoir) r.suggestion = runsSuggerer_(r, internes, parRunner, refs);
  });

  return runs;
}

// Vrai si un même runner ne peut pas faire a puis b (ou b puis a), trajet à vide compris.
function runsIncompatibles_(a, b, refs) {
  const p = a.debut <= b.debut ? a : b;
  const s = p === a ? b : a;
  const besoin = runsTrajet_(refs, p.lieuDo, s.lieuPu) + RUNS_CFG.MARGE_MIN;
  return s.debut.getTime() < p.fin.getTime() + besoin * 60000;
}

function runsMessageConflit_(autre, run, refs) {
  const avant = autre.debut <= run.debut;
  const trajet = avant ? runsTrajet_(refs, autre.lieuDo, run.lieuPu) : runsTrajet_(refs, run.lieuDo, autre.lieuPu);
  return "⚠️ Conflit " + run.runner + " avec " + autre.id + " " + autre.artiste + " (" +
    runsFormatDate_(autre.debut) + "→" + runsFormatHeure_(autre.fin.getHours() * 60 + autre.fin.getMinutes()) +
    ", ~" + trajet + " min de trajet entre les deux)";
}

function runsIndisposDe_(refs, runner, r) {
  return refs.indispos.filter(ind => ind.runner === runner && r.debut < ind.fin && r.fin > ind.debut);
}

function runsSuggerer_(run, internes, parRunner, refs) {
  const jour = runsJourFestival_(run.debut);
  const candidats = [];

  internes.forEach(nom => {
    if (nom === run.runner) return;
    const autres = (parRunner[nom] || []).filter(o => o !== run);
    if (autres.some(o => runsIncompatibles_(run, o, refs))) return;
    if (runsIndisposDe_(refs, nom, run).length) return;
    const places = refs.runners[nom].places;
    if (places && run.pax > places) return;

    const duJour = autres.filter(o => runsJourFestival_(o.debut) === jour);
    const precedent = duJour.filter(o => o.fin <= run.debut).sort((a, b) => b.fin - a.fin)[0];
    const depuis = precedent ? precedent.lieuDo : RUNS_CFG.LIEU_FESTIVAL;
    candidats.push({ nom, aVide: runsTrajet_(refs, depuis, run.lieuPu), nbJour: duJour.length });
  });

  candidats.sort((a, b) => a.aVide - b.aVide || a.nbJour - b.nbJour);
  if (!candidats.length) return "Aucun runner libre";
  return candidats.slice(0, 3).map(c =>
    c.nom + " (" + (c.aVide === 0 ? "sur place" : c.aVide + " min à vide") + ", " + c.nbJour + " run" + (c.nbJour > 1 ? "s" : "") + ")"
  ).join(" · ");
}

// ==========================================
// OUTILS
// ==========================================

function runsTrajet_(refs, de, vers) {
  if (!de || !vers) return RUNS_CFG.TRAJET_DEFAUT_MIN;
  if (de === vers) return 0;
  const aller = refs.trajets[de] && refs.trajets[de][vers];
  if (aller) return aller;
  const retour = refs.trajets[vers] && refs.trajets[vers][de];
  return retour || RUNS_CFG.TRAJET_DEFAUT_MIN;
}

function runsParseHeure_(texte) {
  const m = String(texte || "").match(/(\d{1,2})[:hH](\d{2})/);
  if (!m) return null;
  const h = parseInt(m[1], 10), mn = parseInt(m[2], 10);
  if (h > 23 || mn > 59) return null;
  return h * 60 + mn;
}

function runsCombiner_(date, minutes) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, minutes);
}

function runsJourFestival_(dateHeure) {
  const d = new Date(dateHeure.getTime() - RUNS_CFG.HEURE_DEBUT_JOURNEE * 3600000);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function runsFormatHeure_(minutes) {
  const m = ((minutes % 1440) + 1440) % 1440;
  return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
}

function runsFormatDate_(d) {
  return RUNS_JOURS_COURTS[d.getDay()] + " " + runsFormatHeure_(d.getHours() * 60 + d.getMinutes());
}

function runsEmpreinte_(display) {
  const octets = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify(display));
  return Utilities.base64Encode(octets);
}
