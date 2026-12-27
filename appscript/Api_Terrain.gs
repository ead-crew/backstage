/**
 * APPLI MOBILE - TERRAIN (lot 4, 2027)
 * Trois lectures pour les écrans terrain, toutes en lecture seule et sans contact ni téléphone :
 * - artisteRunner : pays (drapeau) et photo d'un artiste, pour le runner qui l'a dans ses runs.
 * - timeline : horaires de passage de tous les artistes, par scène (visible par tout compte connecté).
 * - arrivees : artistes arrivés, en route, et « sans run » (rôle media).
 * Les fonctions appelées par l'API se terminent par « _ » (Api_Serveur.gs).
 */

// Run vers le festival, dans la forme de l'API.
function terDeLArtiste_(d, a, run) {
  return run.artistes.some(x => x.sheet === a.sheet || (x.idArtiste && x.idArtiste === a.idArtiste));
}

function terJourDate_(d, a) {
  const j = (d.jours || []).find(x => String(a.jourShow || "").toLowerCase().indexOf(x.cle) !== -1);
  return j ? j.date : "";
}

// « 22:45 - 00:00 » -> minutes depuis 06:00 (la nuit compte avec la soirée), 9999 si pas d'heure.
function terMinutes_(h) {
  const m = String(h || "").match(/(\d{1,2}):(\d{2})/);
  if (!m) return 9999;
  const t = Number(m[1]) * 60 + Number(m[2]);
  return t < 360 ? t + 1440 : t;
}

// req : { idArtiste } -> { ok, pays, image }. Réservé au runner qui a cet artiste dans un de ses runs.
function terArtisteRunner_(user, req) {
  const id = String(req.idArtiste || "").trim();
  if (!/^[\w-]{1,20}$/.test(id)) return { ok: false, message: "Artiste invalide." };
  const d = apiDonneesCompletes_();
  const estAMoi = user.runner && d.runs.some(r => r.runner === user.runner && r.artistes.some(a => a.idArtiste === id));
  if (!estAMoi) return { ok: false, message: "Cet artiste n'est pas dans tes runs." };

  const cache = CacheService.getScriptCache();
  let pays = cache.get("ter_pays_" + id);
  if (pays === null) {
    pays = "";
    try {
      const doc = syncLireDoc_("artistes/" + importIdDoc_(id));
      pays = doc && doc.champs && doc.champs.pays ? String(doc.champs.pays) : "";
    } catch (err) {
      console.error("Pays " + id + " : " + err.message);
    }
    cache.put("ter_pays_" + id, pays || "-", 21600);
  } else if (pays === "-") {
    pays = "";
  }
  const photo = logPhoto_({ idArtiste: id });
  return { ok: true, pays: pays, image: photo.ok ? photo.image : "" };
}

// Tous les passages sur scène, triés par jour puis heure. Pas de contact, pas de rider.
function terTimeline_() {
  const d = apiDonneesCompletes_();
  const passages = d.artistes.map(a => ({
    nom: a.nom, scene: a.stage || "", jour: terJourDate_(d, a), show: a.show || "", loge: a.loge || ""
  })).filter(p => p.jour && p.show && terMinutes_(p.show) !== 9999);
  passages.sort((x, y) => x.jour.localeCompare(y.jour) || terMinutes_(x.show) - terMinutes_(y.show));
  return { ok: true, passages: passages, jours: d.jours, maintenant: Date.now() };
}

// Artistes du jour pour le media : arrivés sur le festival, en route, ou sans run (l'appli ne les suit pas).
function terArrivees_() {
  const d = apiDonneesCompletes_();
  const fuseau = Session.getScriptTimeZone();
  const aujourdhui = Utilities.formatDate(new Date(Date.now() - 6 * 3600000), fuseau, "yyyy-MM-dd");
  const jour = (d.jours || []).some(j => j.date === aujourdhui) ? aujourdhui : "";
  const liste = [];
  d.artistes.forEach(a => {
    const date = terJourDate_(d, a);
    if (!date || (jour && date !== jour)) return;
    const vers = d.runs.filter(r => r.lieuDo === d.lieuFestival && r.statut !== "Run annulé" && terDeLArtiste_(d, a, r));
    let etat = "sans-run";
    let heure = "";
    if (vers.some(r => r.statut === "Terminé")) {
      etat = "arrive";
      heure = (vers.filter(r => r.statut === "Terminé")[0].do) || "";
    } else if (vers.some(r => r.statut === "Artiste OK")) {
      etat = "en-route";
      heure = vers.filter(r => r.statut === "Artiste OK")[0].do || "";
    } else if (vers.length) {
      etat = "attendu";
      heure = vers[0].do || vers[0].pu || "";
    }
    liste.push({ nom: a.nom, scene: a.stage || "", show: a.show || "", jour: date, etat: etat, heure: heure });
  });
  liste.sort((x, y) => terMinutes_(x.show) - terMinutes_(y.show) || x.nom.localeCompare(y.nom));
  return { ok: true, jour: jour, artistes: liste, maintenant: Date.now() };
}
