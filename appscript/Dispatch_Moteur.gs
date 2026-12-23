/**
 * DISPATCH WEB - MOTEUR (fonctions pures, sans accès aux feuilles)
 * Jour réel de chaque run, alertes, conflits entre runs d'un même runner (trajet à vide compris),
 * disponibilité de chaque runner pour chaque run.
 */

// Règle unique du jour de pick-up : jour forcé (col. X) sinon jour du show, -1 si [J-1],
// +1 pour un départ, +1 pour une arrivée avant 06:00.
function dispJourDuRun_(jourShow, sens, puMin, commentaire, jourForce) {
  const ordre = Object.keys(DISP_CFG.JOURS_FESTIVAL);
  const force = String(jourForce || "").trim().toLowerCase();
  if (force && DISP_CFG.JOURS_FESTIVAL[force]) return force;

  let idx = ordre.findIndex(j => String(jourShow || "").toLowerCase().indexOf(j) !== -1);
  if (idx === -1) return "";
  if (/\[j-1\]/i.test(commentaire || "")) idx -= 1;
  const s = String(sens || "").toLowerCase();
  if (s.startsWith("dép") || s.startsWith("dep")) idx += 1;
  else if (puMin !== null && puMin < DISP_CFG.HEURE_DEBUT_JOURNEE * 60) idx += 1;
  return ordre[idx] || "";
}

// Nombre de personnes pour les calculs de places, à partir du texte saisi (le pax reste du texte, affiché tel quel).
// Somme des nombres trouvés : « 2 » -> 2, « 2+1 » -> 3, « 3 + chauffeur » -> 3, « ? » ou vide -> 0.
function dispNombrePax_(texte) {
  const nombres = String(texte === null || texte === undefined ? "" : texte).match(/\d+/g) || [];
  return nombres.reduce((somme, n) => somme + Number(n), 0);
}

function dispAnalyser_(runs, refs) {
  runs.forEach(r => {
    r.alertes = [];
    r.dispos = [];
    r.suggestion = "";
    r.conflit = false;
    r.debut = null;
    r.fin = null;

    const iso = DISP_CFG.JOURS_FESTIVAL[r.jour];
    if (iso && r.puMin !== null) {
      const base = new Date(iso + "T00:00:00");
      r.debut = dispCombiner_(base, r.puMin);
      if (r.doMin !== null) r.fin = dispCombiner_(base, r.doMin < r.puMin ? r.doMin + 1440 : r.doMin);
    }
  });

  const actifs = runs.filter(r => r.statut !== DISP_CFG.STATUT_ANNULE);
  actifs.forEach(r => {
    if (!r.jour) r.alertes.push("Jour inconnu (vérifie le jour du show en B9)");
    if (r.puMin === null) r.alertes.push("Heure pick-up manquante");
    else if (r.doMin === null) r.alertes.push("Heure drop-off manquante");
    if (!r.lieuPu || !r.lieuDo) r.alertes.push("Lieu manquant");
    if (r.incoherent) r.alertes.push("Run partagé différent d'une fiche à l'autre : enregistre-le pour réaligner");

    const info = refs.runners[r.runner];
    if (!r.runner || r.runner === DISP_CFG.RUNNER_A_ATTRIBUER) r.alertes.push("Runner à attribuer");
    else if (!info) r.alertes.push("Runner inconnu : " + r.runner);
    else if (info.places && r.pax > info.places) r.alertes.push(r.pax + " pers. pour " + info.places + " places");
  });

  const planifies = actifs.filter(r => r.debut && r.fin);
  const parRunner = {};
  planifies.forEach(r => {
    const info = refs.runners[r.runner];
    if (info && info.type === "Runner") (parRunner[r.runner] = parRunner[r.runner] || []).push(r);
  });

  Object.keys(parRunner).forEach(nom => {
    const liste = parRunner[nom];
    for (let i = 0; i < liste.length; i++) {
      for (let j = i + 1; j < liste.length; j++) {
        if (!dispIncompatibles_(liste[i], liste[j], refs)) continue;
        liste[i].conflit = liste[j].conflit = true;
        liste[i].alertes.push("Conflit " + nom + " : " + dispResumeCourt_(liste[j]));
        liste[j].alertes.push("Conflit " + nom + " : " + dispResumeCourt_(liste[i]));
      }
    }
  });

  planifies.forEach(r => {
    dispIndisposDe_(refs, r.runner, r).forEach(ind => {
      r.conflit = true;
      r.alertes.push(r.runner + " indisponible" + (ind.motif ? " (" + ind.motif + ")" : ""));
    });
  });

  const noms = Object.keys(refs.runners);
  planifies.forEach(r => {
    r.dispos = noms.map(nom => dispDisponibilite_(r, nom, parRunner, refs)).filter(Boolean);
    r.dispos.sort((a, b) => a.rang - b.rang || a.aVide - b.aVide || a.nbJour - b.nbJour);
    const libres = r.dispos.filter(d => d.etat === "libre").slice(0, 3).map(d => d.nom);
    const aRevoir = !r.runner || r.runner === DISP_CFG.RUNNER_A_ATTRIBUER || r.conflit;
    if (aRevoir) r.suggestion = libres.length ? libres.join(", ") : "Aucun runner libre";
  });

  return runs;
}

function dispDisponibilite_(run, nom, parRunner, refs) {
  const info = refs.runners[nom];
  if (!info || info.type === "A attribuer") return null;
  if (info.type !== "Runner") return { nom, etat: "externe", rang: 4, aVide: 0, nbJour: 0, texte: "Externe" };
  if (nom === run.runner) {
    return { nom, etat: "assigne", rang: 0, aVide: 0, nbJour: 0, texte: run.conflit ? "Assigné, en conflit" : "Assigné" };
  }

  const autres = (parRunner[nom] || []).filter(o => o !== run);
  const conflit = autres.find(o => dispIncompatibles_(run, o, refs));
  if (conflit) return { nom, etat: "occupe", rang: 3, aVide: 0, nbJour: 0, texte: "Occupé : " + dispResumeCourt_(conflit) };
  const indispo = dispIndisposDe_(refs, nom, run)[0];
  if (indispo) return { nom, etat: "occupe", rang: 3, aVide: 0, nbJour: 0, texte: "Indisponible" + (indispo.motif ? " (" + indispo.motif + ")" : "") };
  if (info.places && run.pax > info.places) return { nom, etat: "occupe", rang: 3, aVide: 0, nbJour: 0, texte: info.places + " places seulement" };
  const maintenant = Date.now();
  if (info.pause && run.fin.getTime() > maintenant && run.debut.getTime() < maintenant + DISP_CFG.PAUSE_HORIZON_MIN * 60000) {
    return { nom, etat: "occupe", rang: 3, aVide: 0, nbJour: 0, texte: "En pause en ce moment" };
  }

  const jour = dispJourFestival_(run.debut);
  const duJour = autres.filter(o => dispJourFestival_(o.debut) === jour);
  const precedent = duJour.filter(o => o.fin <= run.debut).sort((a, b) => b.fin - a.fin)[0];
  const depuis = precedent ? precedent.lieuDo : DISP_CFG.LIEU_FESTIVAL;
  const aVide = dispTrajet_(refs, depuis, run.lieuPu);
  const texte = (aVide === 0 ? "Libre, déjà sur place" : "Libre · " + aVide + " min à vide depuis " + dispLieuCourt_(depuis)) +
    " · " + (duJour.length ? duJour.length + " run" + (duJour.length > 1 ? "s" : "") : "aucun run") + " ce jour";
  return { nom, etat: "libre", rang: 1, aVide, nbJour: duJour.length, texte };
}

function dispIncompatibles_(a, b, refs) {
  const p = a.debut <= b.debut ? a : b;
  const s = p === a ? b : a;
  const besoin = dispTrajet_(refs, p.lieuDo, s.lieuPu) + DISP_CFG.MARGE_MIN;
  return s.debut.getTime() < p.fin.getTime() + besoin * 60000;
}

function dispIndisposDe_(refs, runner, r) {
  return refs.indispos.filter(ind => ind.runner === runner && r.debut < ind.fin && r.fin > ind.debut);
}

function dispTrajet_(refs, de, vers) {
  if (!de || !vers) return DISP_CFG.TRAJET_DEFAUT_MIN;
  if (de === vers) return 0;
  const aller = refs.trajets[de] && refs.trajets[de][vers];
  if (aller) return aller;
  const retour = refs.trajets[vers] && refs.trajets[vers][de];
  return retour || DISP_CFG.TRAJET_DEFAUT_MIN;
}

function dispResumeCourt_(r) {
  return r.artistes.map(a => a.nom).join(" + ") + " " + DISP_JOURS_COURTS[r.debut.getDay()] + " " +
    dispFormatHeure_(r.puMin) + " " + dispLieuCourt_(r.lieuPu) + " → " + dispLieuCourt_(r.lieuDo);
}

function dispLieuCourt_(lieu) {
  return String(lieu || "").replace(/^[^\p{L}\p{N}]+/u, "").trim();
}

function dispParseHeure_(texte) {
  const m = String(texte || "").match(/(\d{1,2})[:hH](\d{2})/);
  if (!m) return null;
  const h = parseInt(m[1], 10), mn = parseInt(m[2], 10);
  if (h > 23 || mn > 59) return null;
  return h * 60 + mn;
}

function dispCombiner_(date, minutes) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, minutes);
}

function dispJourFestival_(dateHeure) {
  const d = new Date(dateHeure.getTime() - DISP_CFG.HEURE_DEBUT_JOURNEE * 3600000);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function dispFormatHeure_(minutes) {
  const m = ((minutes % 1440) + 1440) % 1440;
  return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0");
}
