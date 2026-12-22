/**
 * GÉOLOCALISATION DES RUNNERS
 * Le runner démarre son service dans l'appli ; tant que l'appli est ouverte elle envoie sa position
 * (à chaque action + toutes les 2 min). Seule la dernière position est gardée (cache, 6 h max), jamais d'historique.
 * Statut manuel Libre / En pause (comme « Cockpit Runner » AppSheet), pris en compte par les suggestions du dispatch.
 */

const GEO_PROP_ETAT = "GEO_ETAT_";   // + runner : { service, pause, depuis }
const GEO_CACHE_POS = "geo_pos_";    // + runner : { lat, lng, precision, t }
const GEO_PROP_LIEUX = "GEO_LIEUX";  // adresse -> [lat, lng] (géocodage gardé)
const GEO_PROP_ALERTES = "GEO_ALERTES_ARRIVEE"; // clé du run -> heure d'envoi de l'alerte « arrive dans ~5 min »

// ==========================================
// ÉTAT DU RUNNER (service / pause)
// ==========================================

function geoEtats_() {
  const tout = PropertiesService.getScriptProperties().getProperties();
  const res = {};
  Object.keys(tout).forEach(k => {
    if (k.indexOf(GEO_PROP_ETAT) !== 0) return;
    try {
      const e = JSON.parse(tout[k]);
      res[e.runner] = e;
    } catch (err) { /* propriété abîmée : ignorée */ }
  });
  return res;
}

function geoEtat_(runner) {
  const brut = PropertiesService.getScriptProperties().getProperty(GEO_PROP_ETAT + geoCle_(runner));
  return brut ? JSON.parse(brut) : { runner, service: false, pause: false, depuis: 0 };
}

// req : { actif } -> début / fin de service
function geoService_(runner, req) {
  const etat = geoEtat_(runner);
  etat.service = !!req.actif;
  etat.pause = false;
  etat.depuis = Date.now();
  PropertiesService.getScriptProperties().setProperty(GEO_PROP_ETAT + geoCle_(runner), JSON.stringify(etat));
  if (!etat.service) CacheService.getScriptCache().remove(GEO_CACHE_POS + geoCle_(runner));
  dispIncrementerVersion_();
  return { ok: true, etat };
}

// req : { pause }
function geoPause_(runner, req) {
  const etat = geoEtat_(runner);
  if (!etat.service) return { ok: false, message: "Commence d'abord ton service." };
  etat.pause = !!req.pause;
  etat.depuis = Date.now();
  PropertiesService.getScriptProperties().setProperty(GEO_PROP_ETAT + geoCle_(runner), JSON.stringify(etat));
  dispIncrementerVersion_();
  return { ok: true, etat };
}

// req : { lat, lng, precision } ; ne change pas la version des données (pas de relecture des fiches).
function geoPosition_(runner, req) {
  const lat = Number(req.lat);
  const lng = Number(req.lng);
  if (!(lat >= -90 && lat <= 90) || !(lng >= -180 && lng <= 180) || (lat === 0 && lng === 0)) {
    return { ok: false, message: "Position invalide." };
  }
  if (!geoEtat_(runner).service) return { ok: false, service: false, message: "Tu n'es pas en service : position non envoyée." };
  const pos = { lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5,
    precision: Math.round(Number(req.precision) || 0), t: Date.now() };
  CacheService.getScriptCache().put(GEO_CACHE_POS + geoCle_(runner), JSON.stringify(pos), DISP_CFG.GEO_POSITION_HEURES * 3600);
  let alerte = null;
  try {
    alerte = geoVerifierArrivee_(runner, pos);
  } catch (err) {
    console.error("Alerte d'arrivée : " + err.message);
  }
  return { ok: true, alerte };
}

// ==========================================
// ALERTE D'ARRIVÉE AU FESTIVAL
// ==========================================

// Artiste à bord (« Artiste OK ») vers le festival et arrivée estimée sous le seuil : loges + dispatch prévenus, une fois par run.
function geoVerifierArrivee_(runner, pos) {
  const d = apiDonneesCompletes_();
  const run = d.runs.find(r => r.runner === runner && r.statut === "Artiste OK" && r.lieuDo === DISP_CFG.LIEU_FESTIVAL);
  const adresse = (d.adresses || {})[DISP_CFG.LIEU_FESTIVAL];
  if (!run || !adresse) return null;
  const festival = geoLieux_({ [DISP_CFG.LIEU_FESTIVAL]: adresse })[0];
  if (!festival) return null;
  const minutes = geoMinutesRestantes_(pos, festival);
  if (minutes > DISP_CFG.ARRIVEE_ALERTE_MIN) return null;

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return null;
  try {
    const props = PropertiesService.getScriptProperties();
    const envoyees = JSON.parse(props.getProperty(GEO_PROP_ALERTES) || "{}");
    const maintenant = Date.now();
    Object.keys(envoyees).forEach(k => { if (envoyees[k] < maintenant - 86400000) delete envoyees[k]; });
    if (envoyees[run.key]) return null;
    envoyees[run.key] = maintenant;
    props.setProperty(GEO_PROP_ALERTES, JSON.stringify(envoyees));
  } finally {
    lock.releaseLock();
  }

  const qui = run.artistes.map(a => a.nom).join(" + ");
  const titre = "🚐 " + qui + (minutes <= 1 ? " arrive maintenant" : " arrive dans ~" + minutes + " min");
  const corps = "Avec " + runner + (run.pax ? " · " + run.pax + " pers." : "") + " → " + dispLieuCourt_(run.lieuDo);
  const conducteur = apiCompteDuRunner_(runner);
  const cibles = Array.from(new Set(apiNomsParRole_("loges").concat(apiNomsParRole_("dispatch-run"))))
    .filter(n => !conducteur || n !== conducteur.nom);
  if (cibles.length) apiEnvoyerPush_(cibles, titre, corps);
  return { run: run.key, minutes };
}

// Distance à vol d'oiseau, corrigée des détours de la route, à vitesse moyenne de campagne.
function geoMinutesRestantes_(pos, lieu) {
  const rad = x => x * Math.PI / 180;
  const dLat = rad(lieu.lat - pos.lat), dLng = rad(lieu.lng - pos.lng);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(pos.lat)) * Math.cos(rad(lieu.lat)) * Math.sin(dLng / 2) ** 2;
  const km = 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(km * DISP_CFG.ARRIVEE_DETOUR / DISP_CFG.ARRIVEE_KMH * 60);
}

// ==========================================
// CARTE
// ==========================================

function geoCarte_() {
  const d = apiDonneesCompletes_();
  const etats = geoEtats_();
  const noms = d.runners.filter(r => r.type === "Runner").map(r => r.nom);
  const positions = CacheService.getScriptCache().getAll(noms.map(n => GEO_CACHE_POS + geoCle_(n)));
  const maintenant = Date.now();

  const runners = d.runners.filter(r => r.type === "Runner").map(r => {
    const etat = etats[r.nom] || { service: false, pause: false };
    const brut = positions[GEO_CACHE_POS + geoCle_(r.nom)];
    return {
      nom: r.nom, couleur: r.couleur, tel: r.tel || "",
      service: !!etat.service, pause: !!etat.pause, depuis: etat.depuis || 0,
      pos: etat.service && brut ? JSON.parse(brut) : null,
      run: geoRunEnCours_(d.runs, r.nom, maintenant)
    };
  });
  return { ok: true, maintenant, runners, lieux: geoLieux_(d.adresses || {}), lieuFestival: d.lieuFestival,
    envoiSecondes: DISP_CFG.GEO_ENVOI_SECONDES, carteSecondes: DISP_CFG.GEO_CARTE_SECONDES };
}

// Run en cours (En Route / Artiste OK), sinon le prochain run à faire dans les 3 h.
function geoRunEnCours_(runs, runner, maintenant) {
  const siens = runs.filter(r => r.runner === runner);
  const resume = (r, prochain) => ({ artistes: r.artistes.map(a => a.nom).join(" + "), pu: r.pu, do: r.do,
    lieuPu: r.lieuPu, lieuDo: r.lieuDo, statut: r.statut, prochain });
  const enCours = siens.find(r => r.statut === "En Route" || r.statut === "Artiste OK");
  if (enCours) return resume(enCours, false);
  const suivant = siens.filter(r => r.statut === DISP_CFG.STATUTS[0] && r.debutMs && r.debutMs > maintenant - 30 * 60000 &&
    r.debutMs < maintenant + 3 * 3600000).sort((a, b) => a.debutMs - b.debutMs)[0];
  return suivant ? resume(suivant, true) : null;
}

// Coordonnées des lieux : « lat, lng » saisi dans _Lieux, sinon adresse géocodée une fois puis gardée.
function geoLieux_(adresses) {
  const props = PropertiesService.getScriptProperties();
  let connus = {};
  try { connus = JSON.parse(props.getProperty(GEO_PROP_LIEUX) || "{}"); } catch (err) { connus = {}; }
  let ajoutes = 0;
  const lieux = [];
  Object.keys(adresses).forEach(nom => {
    const adresse = adresses[nom];
    const m = String(adresse).match(/^\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/);
    let coord = m ? [Number(m[1]), Number(m[2])] : connus[adresse];
    if (coord === undefined && ajoutes < 10) {
      coord = null;
      try {
        const rep = Maps.newGeocoder().setRegion("fr").geocode(adresse);
        const loc = rep.status === "OK" && rep.results[0] && rep.results[0].geometry.location;
        if (loc) coord = [loc.lat, loc.lng];
      } catch (err) {
        console.error("Géocodage " + adresse + " : " + err.message);
      }
      connus[adresse] = coord;
      ajoutes++;
    }
    if (coord) lieux.push({ nom, lat: coord[0], lng: coord[1] });
  });
  if (ajoutes) props.setProperty(GEO_PROP_LIEUX, JSON.stringify(connus));
  return lieux;
}

function geoCle_(nom) {
  return String(nom || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^\w-]/g, "_");
}
