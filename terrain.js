/* EAD Backstage, lot 4 (terrain) :
 * - fiche artiste du runner : drapeau (artiste non français) et photo ;
 * - statuts automatiques par GPS (zone de 200 m autour des lieux) et passage automatique en mode conduite ;
 * - timeline des concerts par scène (gardée hors ligne) ;
 * - écran media : artistes arrivés, sans contact ni téléphone ;
 * - repérage des statuts « auto » pour le dispatch.
 * Les positions viennent de app.js (surPosition). Les écritures de statut passent par App.appliquerStatut. */
window.Terrain = (function () {
  const esc = s => App.esc(s);

  // ---------- Réglages ----------
  const RAYON_M = 500;          // « arrivé » : à moins de 500 m du lieu (200 m était trop juste en pratique)
  const SORTIE_M = 550;         // « reparti » : à plus de 550 m (marge pour éviter les allers-retours autour de la limite)
  const FIXES_MIN = 2;          // positions consécutives avant de changer le statut (un seul point GPS faux ne suffit pas)
  const TROU_MS = 120000;       // au-delà, le suivi est considéré comme interrompu : l'appli propose au lieu de changer seule
  const PRECISION_MAX_M = 150;  // une position moins précise est ignorée
  const CONDUITE_KMH = 20;      // vitesse qui déclenche le mode conduite...
  const CONDUITE_MS = 8000;     // ...si elle dure au moins ce temps
  const ARRET_KMH = 5;          // en dessous, le runner est à l'arrêt
  const ARRET_MS = 60000;       // à l'arrêt depuis 1 min : le mode conduite pourra de nouveau s'ouvrir seul
  const LIEUX_VALIDITE_MS = 6 * 3600000;

  const lire = (cle, defaut) => { try { return JSON.parse(localStorage.getItem(cle) || "null") || defaut; } catch (e) { return defaut; } };
  const ecrire = (cle, valeur) => { try { localStorage.setItem(cle, JSON.stringify(valeur)); } catch (e) { /* stockage plein */ } };

  function distanceM(a, b) {
    const rad = x => x * Math.PI / 180;
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 6371000 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  }

  // ==========================================
  // FICHE ARTISTE : DRAPEAU ET PHOTO
  // ==========================================

  const INFO = {};                       // idArtiste -> { pays, image } (image : "" = pas de photo, undefined = pas encore chargée)
  const PAYS_CACHE = lire("ead_pays", {}); // idArtiste -> code pays, gardé pour fonctionner sans réseau
  const FILE = [];
  let enCours = 0;

  function codePays(texte) {
    const m = String(texte || "").trim().match(/^([A-Za-z]{2})\b/);
    return m ? m[1].toUpperCase() : "";
  }
  function drapeauEmoji(code) {
    return code.length === 2 ? String.fromCodePoint(...code.split("").map(c => 127397 + c.charCodeAt(0))) : "";
  }
  function initiales(nom) {
    return String(nom || "").split(/\s+/).map(m => m[0] || "").join("").slice(0, 2).toUpperCase();
  }

  // Drapeau affiché seulement pour un artiste qui n'est pas français.
  function drapeauHtml(id) {
    const code = (INFO[id] && INFO[id].pays) || PAYS_CACHE[id] || "";
    if (!code || code === "FR") return "";
    return `<span class="t-drapeau" title="${esc(code)}">${esc(drapeauEmoji(code) || code)}</span>`;
  }

  function avatarHtml(a) {
    const id = a.idArtiste || "";
    const img = INFO[id] && INFO[id].image;
    return `<span class="t-avatar" data-t-id="${esc(id)}"${img ? ` style="background-image:url('${img}')"` : ""}>${img ? "" : esc(initiales(a.nom))}</span>`;
  }

  // Photo gardée dans le cache du navigateur (hors du localStorage, qui sature vite).
  async function photoEnCache(id) {
    if (!window.caches) return "";
    const rep = await (await caches.open("ead-photos")).match("/photo/" + encodeURIComponent(id));
    return rep ? rep.text() : "";
  }
  async function gardePhoto(id, image) {
    if (!window.caches || !image) return;
    await (await caches.open("ead-photos")).put("/photo/" + encodeURIComponent(id), new Response(image));
  }

  function majArtiste(id) {
    const i = INFO[id];
    if (!i) return;
    document.querySelectorAll(`[data-t-id="${CSS.escape(id)}"]`).forEach(el => {
      if (i.image) { el.style.backgroundImage = `url('${i.image}')`; el.textContent = ""; }
    });
    document.querySelectorAll(`[data-t-flag="${CSS.escape(id)}"]`).forEach(el => { el.innerHTML = drapeauHtml(id); });
  }

  function suivante() {
    while (enCours < 2 && FILE.length) {
      const id = FILE.shift();
      enCours++;
      (async () => {
        const i = INFO[id] = INFO[id] || {};
        i.image = await photoEnCache(id).catch(() => "");
        if (i.image) majArtiste(id);
        if (!navigator.onLine) return;
        const res = await App.api("artisteRunner", { idArtiste: id });
        if (!res.ok) return;
        i.pays = codePays(res.pays);
        PAYS_CACHE[id] = i.pays;
        ecrire("ead_pays", PAYS_CACHE);
        if (/^data:image\/[\w+.-]+;base64,[\w+/=]+$/.test(res.image || "")) {
          i.image = res.image;
          gardePhoto(id, res.image).catch(() => {});
        }
        majArtiste(id);
      })().catch(() => {}).finally(() => { INFO[id].fait = true; enCours--; suivante(); });
    }
  }

  // À appeler après chaque rendu de l'écran runner : charge ce qui manque (une seule fois par artiste et par session).
  function hydrater(conteneur) {
    conteneur.querySelectorAll("[data-t-id]").forEach(el => {
      const id = el.dataset.tId;
      if (!id || INFO[id] || FILE.indexOf(id) !== -1) return;
      INFO[id] = { pays: PAYS_CACHE[id] || "" };
      FILE.push(id);
    });
    suivante();
  }

  // ==========================================
  // LIEUX (coordonnées)
  // ==========================================

  let LIEUX = (lire("ead_lieux", null) || {}).lieux || [];

  async function chargerLieux() {
    const c = lire("ead_lieux", null);
    if (c && Date.now() - c.t < LIEUX_VALIDITE_MS) { LIEUX = c.lieux; return; }
    try {
      const res = await App.api("carte");
      if (res.ok && Array.isArray(res.lieux)) {
        LIEUX = res.lieux.map(l => ({ nom: l.nom, lat: l.lat, lng: l.lng }));
        ecrire("ead_lieux", { t: Date.now(), lieux: LIEUX });
      }
    } catch (err) { /* hors ligne : on garde les coordonnées déjà connues */ }
  }
  const lieu = nom => LIEUX.find(l => l.nom === nom) || null;

  // ==========================================
  // STATUTS AUTOMATIQUES
  // ==========================================

  // État par run (gardé si l'appli est rechargée) : arrivé au pick-up, transitions bloquées après « Annuler » ou « Non ».
  let ETAT = lire("ead_auto", {});
  const COMPTEURS = {};           // run + cible -> nombre de positions consécutives qui remplissent la condition
  const E = { dernierT: 0, precedent: null, interrompu: true, rapideDepuis: 0, arretDepuis: 0, bloqueConduite: false };
  const PROPOSITIONS = {};        // run -> statut proposé, en attente de réponse

  function etatRun(key) {
    if (!ETAT[key]) ETAT[key] = { arrivePu: false, bloque: {}, refuse: {}, auto: null };
    return ETAT[key];
  }
  const sauver = () => ecrire("ead_auto", ETAT);

  // Un run encore actif seulement : le reste est nettoyé pour ne pas faire grossir le stockage.
  function nettoyer(runs) {
    if (!runs.length) return; // runs pas encore chargés : on ne perd pas l'état
    const gardes = new Set(runs.map(r => r.key));
    Object.keys(ETAT).forEach(k => { if (!gardes.has(k)) delete ETAT[k]; });
    sauver();
  }

  function demarrer() {
    chargerLieux();
    nettoyer(App.runsRunner());
  }

  function surPosition(p) {
    const c = p.coords;
    const pos = { lat: c.latitude, lng: c.longitude, acc: c.accuracy || 0, t: p.timestamp || Date.now(), v: c.speed };
    verifierVitesse(pos);
    if (pos.acc > PRECISION_MAX_M) return;
    const apresTrou = E.interrompu || !E.dernierT || pos.t - E.dernierT > TROU_MS;
    E.dernierT = pos.t;
    E.interrompu = false;
    try { evaluer(pos, apresTrou); } catch (err) { console.warn("Statuts automatiques : " + err.message); }
    E.precedent = pos;
  }

  // Alerte d'arrivée à 1 km : le serveur décide (une seule alerte par run) ; on lui envoie la position dès qu'on s'approche,
  // sans attendre l'envoi périodique (toutes les 2 min). Au plus un envoi toutes les 20 s dans cette zone.
  const APPROCHE_M = 1300;
  const BOUTON_M = 3000;          // le bouton « J'arrive » n'est proposé qu'à moins de 3 km du festival
  let dernierApproche = 0;
  let procheFestival = false;
  function verifierApproche(pos) {
    const r = App.runsRunner().find(x => x.statut === "Artiste OK" && x.lieuDo === App.donneesFestival());
    const fest = r && lieu(r.lieuDo);
    const proche = !!fest && distanceM(pos, fest) <= BOUTON_M;
    if (proche !== procheFestival) { procheFestival = proche; App.redessiner(); }
    if (!fest || distanceM(pos, fest) > APPROCHE_M || Date.now() - dernierApproche < 20000) return;
    dernierApproche = Date.now();
    App.api("geoPosition", { lat: pos.lat, lng: pos.lng, precision: pos.acc }).then(res => {
      if (res && res.alerte) App.marquerArrivee(res.alerte.run);
    }).catch(() => {});
  }
  const procheDuFestival = () => procheFestival;

  function evaluer(pos, apresTrou) {
    verifierApproche(pos);
    App.runsRunner().filter(r => r.statut === "En Route" || r.statut === "Artiste OK").forEach(r => {
      const pu = lieu(r.lieuPu), fin = lieu(r.lieuDo);
      if (!pu || !fin || distanceM(pu, fin) < 2 * SORTIE_M) return; // lieux trop proches pour distinguer l'étape : statut à la main
      const st = etatRun(r.key);
      let cible = "";
      let ok = false;
      if (r.statut === "En Route") {
        cible = "Artiste OK";
        const d = distanceM(pos, pu);
        if (d <= RAYON_M && !st.arrivePu) { st.arrivePu = true; sauver(); }
        ok = st.arrivePu && d > SORTIE_M;
      } else {
        cible = "Terminé";
        ok = distanceM(pos, fin) <= RAYON_M;
      }
      const cle = r.key + "|" + cible;
      COMPTEURS[cle] = ok ? (COMPTEURS[cle] || 0) + 1 : 0;
      if (!ok || st.bloque[cible] || st.refuse[cible] || PROPOSITIONS[r.key]) return;
      // « Terminé » se valide toujours à la main : l'appli propose seulement. « Artiste OK » est automatique, sauf suivi interrompu.
      if (apresTrou || (cible === "Terminé" && COMPTEURS[cle] >= FIXES_MIN)) proposer(r, cible);
      else if (COMPTEURS[cle] >= FIXES_MIN) appliquer(r, cible);
    });
  }

  async function appliquer(r, cible) {
    const st = etatRun(r.key);
    if (st.enCours) return;
    st.enCours = true;
    const avant = r.statut;
    try {
      const res = await App.appliquerStatut(r.key, cible, { auto: true, avant });
      if (res === false) return;
      st.auto = { statut: cible, avant, t: Date.now() };
      sauver();
      App.toast("🤖 Statut passé automatiquement à « " + cible + " » (bouton Annuler sur le run)");
      if (navigator.vibrate) navigator.vibrate(150);
    } finally {
      st.enCours = false;
    }
  }

  // Annule un statut automatique : retour au statut d'avant, et la même transition ne se refait plus seule sur ce run.
  async function annuler(key) {
    const r = App.runsRunner().find(x => x.key === key);
    if (!r) return;
    const st = etatRun(key);
    const avant = r.statutAvant || (st.auto && st.auto.statut === r.statut ? st.auto.avant : "") || (r.statut === "Terminé" ? "Artiste OK" : "En Route");
    st.bloque[r.statut] = true; // le statut qu'on annule est la cible de la transition : elle ne se refait plus seule
    st.auto = null;
    sauver();
    await App.appliquerStatut(key, avant, { auto: false });
    App.toast("Statut annulé : « " + avant + " »");
  }

  // Run dont le statut vient d'être changé par le GPS (Firestore, sinon mémoire du téléphone).
  function estAutoRun(r) {
    if (r.statutAuto) return true;
    const st = ETAT[r.key];
    return !!(st && st.auto && st.auto.statut === r.statut);
  }

  function badgeAuto(r) {
    return estAutoRun(r) ? `<div class="t-auto"><span>🤖 Statut passé automatiquement</span><button class="bouton gris" data-t-annuler="${esc(r.key)}">Annuler</button></div>` : "";
  }

  // ---------- Proposition après un suivi interrompu ----------

  const LIBELLE_PROPOSITION = { "Artiste OK": "Tu as quitté le lieu de départ.", "Terminé": "Tu es arrivé à destination : valide le run." };

  function proposer(r, cible) {
    PROPOSITIONS[r.key] = cible;
    let b = document.getElementById("t-proposition");
    if (!b) {
      b = document.createElement("div");
      b.id = "t-proposition";
      document.body.appendChild(b);
    }
    b.dataset.key = r.key;
    b.dataset.cible = cible;
    b.innerHTML = `<div class="txt"><b>📍 ${esc(LIBELLE_PROPOSITION[cible] || "")}</b>
      <span>${cible === "Terminé" ? "Marquer" : "Le suivi GPS a été interrompu : passer"} ce run ${cible === "Terminé" ? "comme" : "à"} « ${esc(cible)} » ?</span></div>
      <button class="bouton" data-t-oui>Oui</button><button class="bouton gris" data-t-non>Non</button>`;
  }

  function repondre(oui) {
    const b = document.getElementById("t-proposition");
    if (!b) return;
    const key = b.dataset.key, cible = b.dataset.cible;
    b.remove();
    delete PROPOSITIONS[key];
    const r = App.runsRunner().find(x => x.key === key);
    const st = etatRun(key);
    if (oui && r && r.statut !== cible) appliquer(r, cible);
    else if (!oui) { st.refuse[cible] = true; sauver(); }
  }

  // ---------- Mode conduite automatique ----------

  function vitesseKmh(pos) {
    if (pos.v != null && pos.v >= 0) return pos.v * 3.6;
    const p = E.precedent;
    const dt = p ? (pos.t - p.t) / 1000 : 0;
    return dt >= 2 && dt <= 30 ? distanceM(pos, p) / dt * 3.6 : null;
  }

  function verifierVitesse(pos) {
    if (pos.acc > 100) return;
    const kmh = vitesseKmh(pos);
    if (kmh === null) return;
    if (!App.serviceActif() || App.enPause()) { E.rapideDepuis = 0; return; }
    if (kmh >= CONDUITE_KMH) {
      E.arretDepuis = 0;
      if (!E.rapideDepuis) E.rapideDepuis = pos.t;
      if (!E.bloqueConduite && !App.conduiteOuverte() && pos.t - E.rapideDepuis >= CONDUITE_MS) {
        E.bloqueConduite = true; // une seule ouverture par trajet
        App.ouvrirConduite();
        App.toast("🚗 Mode conduite ouvert automatiquement");
      }
      return;
    }
    E.rapideDepuis = 0;
    if (kmh >= ARRET_KMH) { E.arretDepuis = 0; return; }
    if (!E.arretDepuis) E.arretDepuis = pos.t;
    else if (pos.t - E.arretDepuis >= ARRET_MS) E.bloqueConduite = false;
  }

  // Le runner a quitté le mode conduite à la main : il ne se rouvre pas tant qu'il roule.
  function conduiteQuittee() { E.bloqueConduite = true; }

  // ==========================================
  // DISPATCH : RUNS AVEC STATUT AUTOMATIQUE
  // ==========================================

  let AUTO_SET = new Set();
  let AUTO_STOP = null;

  async function suivreAuto(surChangement) {
    if (AUTO_STOP || App.secoursActif()) return;
    try {
      const db = await App.firestoreOuvert();
      if (!db || AUTO_STOP) return;
      AUTO_STOP = Donnees.ecouter(db.collection("runs").where("statutAuto", "==", true), snap => {
        AUTO_SET = new Set(snap.documents.map(d => d.id));
        surChangement();
      }, () => {});
    } catch (err) { /* sans Firestore, pas de mention « auto » */ }
  }
  function arreterAuto() {
    if (AUTO_STOP) AUTO_STOP();
    AUTO_STOP = null;
    AUTO_SET = new Set();
  }
  const estAuto = key => AUTO_SET.has(key);

  // ==========================================
  // TIMELINE DES CONCERTS
  // ==========================================

  const T = { jour: "", minuteur: null, donnees: lire("ead_timeline", null) };
  const hhmm = ms => App.heureCourte(new Date(ms));

  // « 22:45 - 00:00 » d'un jour (date AAAA-MM-JJ) -> { debut, fin } en ms ; la nuit compte avec la soirée (avant 06 h = lendemain).
  function creneau(jour, show) {
    const h = String(show).match(/(\d{1,2}):(\d{2})(?:\s*[-–]\s*(\d{1,2}):(\d{2}))?/);
    if (!h) return null;
    const base = new Date(jour + "T00:00:00").getTime();
    const minutes = (hh, mm) => { const t = Number(hh) * 60 + Number(mm); return t < 360 ? t + 1440 : t; };
    const debut = minutes(h[1], h[2]);
    const fin = h[3] !== undefined ? minutes(h[3], h[4]) : debut + 60;
    return { debut: base + debut * 60000, fin: base + (fin > debut ? fin : fin + 1440) * 60000 };
  }

  function jourParDefaut(jours) {
    const auj = App.jourFestival(Date.now());
    const j = jours.find(x => x.date === auj);
    return (j || jours[0] || {}).date || "";
  }

  async function rendreTimeline(vue) {
    if (!vue.querySelector("#t-timeline")) vue.innerHTML = `<div id="t-timeline"></div>`;
    dessinerTimeline();
    clearInterval(T.minuteur);
    T.minuteur = setInterval(() => {
      if (!document.getElementById("t-timeline")) { fermer(); return; }
      if (document.visibilityState === "visible") dessinerTimeline();
    }, 30000);
    if (!navigator.onLine) return;
    try {
      const res = await App.api("timeline");
      if (res.ok) { T.donnees = { passages: res.passages, jours: res.jours, t: Date.now() }; ecrire("ead_timeline", T.donnees); dessinerTimeline(); }
    } catch (err) { /* hors ligne : la copie gardée reste affichée */ }
  }

  function dessinerTimeline() {
    const el = document.getElementById("t-timeline");
    if (!el) return;
    const d = T.donnees;
    if (!d || !d.passages.length) { el.innerHTML = `<div class="vide">Pas encore de passage programmé.${navigator.onLine ? "" : "<br>Hors ligne : ouvre cet écran une fois avec du réseau pour le garder."}</div>`; return; }
    if (!T.jour || !d.jours.some(j => j.date === T.jour)) T.jour = jourParDefaut(d.jours);
    const maintenant = Date.now();
    const duJour = d.passages.filter(p => p.jour === T.jour).map(p => Object.assign({ c: creneau(p.jour, p.show) }, p)).filter(p => p.c);
    const scenes = [];
    duJour.forEach(p => { if (scenes.indexOf(p.scene) === -1) scenes.push(p.scene); });
    scenes.sort((a, b) => a.localeCompare(b));
    const enCours = duJour.filter(p => p.c.debut <= maintenant && maintenant < p.c.fin);
    const jourEnCours = T.jour === App.jourFestival(maintenant);

    const ligne = p => {
      const etat = p.c.debut <= maintenant && maintenant < p.c.fin ? "en-cours" : p.c.fin <= maintenant ? "fini" : "";
      const reste = etat === "en-cours" ? `<small>jusqu'à ${hhmm(p.c.fin)}</small>` : etat === "" && jourEnCours && p.c.debut - maintenant < 3600000 ? `<small>${esc(dansMin(p.c.debut - maintenant))}</small>` : "";
      return `<div class="t-passage ${etat}"><b class="t-h">${hhmm(p.c.debut)}</b>
        <span class="t-qui">${esc(p.nom)}${etat === "en-cours" ? ` <span class="t-live">● en ce moment</span>` : ""}</span>${reste}</div>`;
    };

    let html = `<div class="jours">${d.jours.filter(j => d.passages.some(p => p.jour === j.date)).map(j =>
      `<button data-t-jour="${esc(j.date)}" class="${j.date === T.jour ? "actif" : ""}">${esc(j.cle)}</button>`).join("")}</div>`;
    if (jourEnCours) {
      html += `<div class="bloc t-maintenant"><b>En ce moment</b>${enCours.length
        ? enCours.map(p => `<div>${esc(p.scene || "Scène ?")} : <b>${esc(p.nom)}</b> <small>(jusqu'à ${hhmm(p.c.fin)})</small></div>`).join("")
        : `<div class="info">Aucun concert pour l'instant.</div>`}</div>`;
    }
    html += scenes.map(s => `<div class="titre-section">🎪 ${esc(s || "Scène non précisée")}</div>` +
      duJour.filter(p => p.scene === s).sort((a, b) => a.c.debut - b.c.debut).map(ligne).join("")).join("");
    html += `<div class="info t-note">Horaires prévus dans les fiches. ${d.t ? "Mis à jour à " + hhmm(d.t) + (navigator.onLine ? "." : " (hors ligne).") : ""}</div>`;
    el.innerHTML = html;
  }

  function dansMin(ms) {
    const m = Math.round(ms / 60000);
    return m < 1 ? "maintenant" : "dans " + m + " min";
  }

  // ==========================================
  // MEDIA : ARTISTES ARRIVÉS
  // ==========================================

  const M = { minuteur: null, donnees: lire("ead_media", null) };
  const LIBELLES_MEDIA = [["arrive", "✅ Arrivés"], ["en-route", "🚐 En route vers le festival"], ["attendu", "🕒 Attendus"], ["sans-run", "Sans run (suivi hors appli)"]];

  async function rendreMedia(vue) {
    if (!vue.querySelector("#t-media")) vue.innerHTML = `<div id="t-media"></div>`;
    dessinerMedia();
    clearInterval(M.minuteur);
    const charger = async () => {
      if (!navigator.onLine || document.visibilityState !== "visible" || !document.getElementById("t-media")) return;
      try {
        const res = await App.api("arrivees");
        if (res.ok) { M.donnees = { artistes: res.artistes, jour: res.jour, t: Date.now() }; ecrire("ead_media", M.donnees); dessinerMedia(); }
        else App.toast(res.message, true);
      } catch (err) { /* hors ligne : la dernière liste reste affichée */ }
    };
    M.minuteur = setInterval(() => { if (!document.getElementById("t-media")) fermer(); else charger(); }, 20000);
    charger();
  }

  function dessinerMedia() {
    const el = document.getElementById("t-media");
    if (!el) return;
    const d = M.donnees;
    if (!d) { el.innerHTML = `<div class="vide">Chargement…</div>`; return; }
    let html = `<h2 class="b-titre">Artistes du jour</h2>`;
    LIBELLES_MEDIA.forEach(([etat, titre]) => {
      const liste = d.artistes.filter(a => a.etat === etat);
      if (!liste.length) return;
      html += `<div class="titre-section">${titre} (${liste.length})</div>` + liste.map(a =>
        `<div class="t-media-ligne ${etat}"><b class="t-h">${esc(a.heure || a.show.slice(0, 5) || "--:--")}</b>
          <span class="t-qui">${esc(a.nom)}<small>${esc([a.scene, a.show && "Show " + a.show].filter(Boolean).join(" · "))}</small></span></div>`).join("");
    });
    if (!d.artistes.length) html += `<div class="vide">Aucun artiste programmé aujourd'hui.</div>`;
    html += `<div class="info t-note">${d.t ? "Mis à jour à " + hhmm(d.t) + (navigator.onLine ? "." : " (hors ligne).") : ""} L'heure des arrivés est l'heure prévue de la voiture.</div>`;
    el.innerHTML = html;
  }

  function fermer() {
    clearInterval(T.minuteur);
    clearInterval(M.minuteur);
    T.minuteur = M.minuteur = null;
  }

  // Déconnexion : rien de ce qui concerne ce compte ne reste en mémoire ou sur le téléphone.
  function reinitialiser() {
    fermer();
    arreterAuto();
    ETAT = {};
    Object.keys(PROPOSITIONS).forEach(k => delete PROPOSITIONS[k]);
    Object.assign(E, { dernierT: 0, precedent: null, interrompu: true, rapideDepuis: 0, arretDepuis: 0, bloqueConduite: false });
    ["ead_auto", "ead_pays", "ead_lieux", "ead_timeline", "ead_media", "ead_carte_cache"].forEach(k => localStorage.removeItem(k));
    LIEUX = [];
    T.donnees = M.donnees = null;
    Object.keys(INFO).forEach(k => delete INFO[k]);
    Object.keys(PAYS_CACHE).forEach(k => delete PAYS_CACHE[k]);
    const b = document.getElementById("t-proposition");
    if (b) b.remove();
    if (window.caches) caches.delete("ead-photos").catch(() => {});
  }

  // ---------- Clics ----------

  document.addEventListener("click", e => {
    let el;
    if ((el = e.target.closest("[data-t-annuler]"))) { annuler(el.dataset.tAnnuler); return; }
    if (e.target.closest("[data-t-oui]")) { repondre(true); return; }
    if (e.target.closest("[data-t-non]")) { repondre(false); return; }
    if ((el = e.target.closest("[data-t-jour]"))) { T.jour = el.dataset.tJour; dessinerTimeline(); }
  });

  return {
    avatarHtml, drapeauHtml, hydrater, badgeAuto, procheDuFestival, demarrer, surPosition, conduiteQuittee, annuler,
    suivreAuto, arreterAuto, estAuto, rendreTimeline, rendreMedia, fermer, reinitialiser,
    _test: { distanceM, creneau, codePays, drapeauEmoji }
  };
})();
