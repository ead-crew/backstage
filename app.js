/* EAD Backstage : connexion, onglets par rôle, synchro avec Apps Script, écrans runner / loges / moi, notifications. */
const CFG = self.APP_CONFIG;
const A = {
  jeton: localStorage.getItem("ead_jeton"),
  moi: JSON.parse(localStorage.getItem("ead_moi") || "null"),
  donnees: JSON.parse(localStorage.getItem("ead_donnees") || "null"),
  onglet: localStorage.getItem("ead_onglet") || "",
  enCours: 0,
  minuteur: null,
  ecoutePush: false
};
const $ = s => document.querySelector(s);

const ONGLETS = [
  { cle: "runs", roles: ["runner"], icone: "🚐", nom: "Mes runs" },
  { cle: "dispatch", roles: ["dispatch"], icone: "🗂️", nom: "Dispatch" },
  { cle: "loges", roles: ["loges", "dispatch"], icone: "🎪", nom: "Loges" },
  { cle: "carte", roles: null, icone: "🗺️", nom: "Carte" },
  { cle: "moi", roles: null, icone: "👤", nom: "Moi" }
];
const ETAPES = [["En Route", "🚗 En route"], ["Artiste OK", "🙋 Artiste OK"], ["Terminé", "✅ Terminé"]];

// ---------- Outils ----------

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function court(lieu) { return String(lieu || "").replace(/^[^\p{L}\p{N}]+/u, "").trim(); }
function toast(texte, ko) {
  const t = $("#toast");
  t.textContent = texte;
  t.className = ko ? "ko" : "";
  t.style.display = "block";
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.style.display = "none"), ko ? 6000 : 3000);
}
function etat(texte, ko) {
  const e = $("#etat");
  if (e) { e.textContent = texte; e.className = "etat" + (ko ? " ko" : ""); }
}
function heureCourte(d) { return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }); }
function parDebut(a, b) { return (a.debutMs || 9e15) - (b.debutMs || 9e15) || String(a.pu).localeCompare(String(b.pu)); }
function estIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent); }
function estInstallee() { return window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; }
function jourFestival(ms) {
  const d = new Date(ms - 6 * 3600000);
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}
function dans(ms) {
  const min = Math.round((ms - Date.now()) / 60000);
  if (Math.abs(min) < 1) return "maintenant";
  if (min > 0) return min < 60 ? "dans " + min + " min" : min < 1440 ? "dans " + Math.floor(min / 60) + " h " + String(min % 60).padStart(2, "0") : "";
  return -min < 60 ? "il y a " + (-min) + " min" : "";
}
function lienItineraire(lieu) {
  const adresse = (A.donnees.adresses || {})[lieu] || court(lieu);
  return "https://www.google.com/maps/dir/?api=1&destination=" + encodeURIComponent(adresse);
}

// ---------- Appels au serveur ----------

async function api(action, params) {
  const rep = await fetch(CFG.API_URL, {
    method: "POST",
    body: JSON.stringify({ app: "ead-runs", action, token: A.jeton, params: params || {} })
  });
  if (!rep.ok) throw new Error("Serveur indisponible (" + rep.status + ")");
  const json = await rep.json();
  if (json.auth === false) {
    seDeconnecter(true);
    throw new Error(json.message);
  }
  return json;
}

async function rafraichir() {
  try {
    const res = await api("donnees");
    if (!res.ok) throw new Error(res.message);
    A.donnees = res.donnees;
    A.moi = res.donnees.utilisateur;
    localStorage.setItem("ead_moi", JSON.stringify(A.moi));
    try { localStorage.setItem("ead_donnees", JSON.stringify(A.donnees)); } catch (e) { /* stockage plein : on garde en mémoire */ }
    etat("✓ " + heureCourte(new Date()));
    rendre();
    suivrePosition();
  } catch (err) {
    etat("⚠ Hors ligne", true);
    if (!A.donnees) $("#vue").innerHTML = `<div class="vide">Impossible de charger les données.<br>${esc(err.message)}</div>`;
  }
}

async function sonder() {
  if (!A.jeton || A.enCours || document.visibilityState !== "visible") return;
  try {
    const p = await api("poll");
    A.presence = p.presence || [];
    const presence = document.getElementById("d-presence");
    if (presence) presence.innerHTML = A.presence.map(u => `<span>${esc(u)}</span>`).join("");
    if (!A.donnees || p.version !== A.donnees.version) await rafraichir();
    else etat("✓ " + heureCourte(new Date()));
  } catch (err) {
    etat("⚠ Hors ligne", true);
  }
}

async function ecrire(action, params, messageOk) {
  A.enCours++;
  etat("⏳ Envoi…");
  try {
    const res = await api(action, params);
    if (!res.ok) toast(res.message, true);
    else if (messageOk) toast(messageOk);
    return res;
  } catch (err) {
    toast("Pas envoyé : " + err.message, true);
    etat("⚠ Hors ligne", true);
    return { ok: false };
  } finally {
    A.enCours--;
    await rafraichir();
  }
}

// ---------- Connexion ----------

function afficherConnexion(message) {
  $("#racine").innerHTML = `
    <div class="connexion"><form id="fConnexion">
      <h1>🚐 EAD Backstage</h1>
      <p>${esc(CFG.FESTIVAL)} · runs et loges</p>
      <input id="cNom" placeholder="Ton prénom" autocomplete="username" required>
      <input id="cCode" placeholder="Code personnel" inputmode="numeric" autocomplete="current-password" type="password" required>
      <button class="bouton" type="submit">Se connecter</button>
      <p id="cMessage" style="color:#a40e26">${esc(message || "")}</p>
      <p>Pas de code ? Demande-le au dispatch.</p>
    </form></div>`;
  $("#cNom").value = localStorage.getItem("ead_dernier_nom") || "";
  $("#fConnexion").addEventListener("submit", async e => {
    e.preventDefault();
    const bouton = e.target.querySelector("button");
    bouton.disabled = true;
    try {
      const res = await api("connexion", { nom: $("#cNom").value, code: $("#cCode").value });
      if (!res.ok) throw new Error(res.message);
      A.jeton = res.token;
      A.moi = res.utilisateur;
      localStorage.setItem("ead_jeton", A.jeton);
      localStorage.setItem("ead_moi", JSON.stringify(A.moi));
      localStorage.setItem("ead_dernier_nom", $("#cNom").value);
      lancer();
    } catch (err) {
      $("#cMessage").textContent = err.message;
      bouton.disabled = false;
    }
  });
}

function seDeconnecter(expiree) {
  if (A.jeton && !expiree) api("deconnexion").catch(() => {});
  ["ead_jeton", "ead_moi", "ead_donnees", "ead_onglet"].forEach(k => localStorage.removeItem(k));
  Object.assign(A, { jeton: null, moi: null, donnees: null, onglet: "" });
  clearInterval(A.minuteur);
  clearInterval(GEO.minuteur);
  GEO.minuteur = null;
  if (window.Dispatch) Dispatch.fermer();
  if (window.Carte) Carte.fermer();
  afficherConnexion(expiree ? "Session expirée, reconnecte-toi." : "");
}

// ---------- Structure ----------

function ongletsVisibles() {
  return ONGLETS.filter(o => !o.roles || (A.moi && o.roles.some(r => A.moi.roles.indexOf(r) !== -1)));
}

function lancer() {
  $("#racine").innerHTML = `
    <div class="entete"><span class="titre">🚐 EAD Backstage</span><span id="etat" class="etat">…</span></div>
    <main id="vue"></main>
    <nav class="onglets" id="onglets"></nav>`;
  const visibles = ongletsVisibles();
  if (!visibles.some(o => o.cle === A.onglet)) A.onglet = visibles[0].cle;
  dessinerOnglets();
  if (A.donnees) rendre();
  else $("#vue").innerHTML = `<div class="vide">Chargement…</div>`;
  rafraichir();
  clearInterval(A.minuteur);
  A.minuteur = setInterval(sonder, (CFG.POLL_SECONDES || 15) * 1000);
  activerNotifs(true);
}

function dessinerOnglets() {
  $("#onglets").innerHTML = ongletsVisibles().map(o =>
    `<button data-onglet="${o.cle}" class="${o.cle === A.onglet ? "actif" : ""}"><b>${o.icone}</b>${esc(o.nom)}</button>`).join("");
}

function rendre() {
  if (!A.donnees || !$("#vue")) return;
  if (A.onglet !== "dispatch" && window.Dispatch) Dispatch.fermer();
  if (A.onglet !== "loges" && window.Loges) Loges.fermer();
  if (A.onglet !== "carte" && window.Carte) Carte.fermer();
  if (A.onglet === "runs") rendreRunner();
  else if (A.onglet === "loges") Loges.rendre($("#vue"), A.donnees);
  else if (A.onglet === "carte") Carte.rendre($("#vue"));
  else if (A.onglet === "dispatch") Dispatch.rendre($("#vue"), A.donnees, A.presence || []);
  else rendreMoi();
}

// ---------- Écran runner ----------

function rendreRunner() {
  const d = A.donnees;
  if (!A.moi.runner) {
    $("#vue").innerHTML = `<div class="vide">Ton compte n'est relié à aucun runner.<br>Demande au dispatch de remplir la colonne « Runner » de ton compte.</div>`;
    return;
  }
  const runs = d.runs.filter(r => r.runner === A.moi.runner).sort(parDebut);
  const actifs = runs.filter(r => r.statut !== "Terminé" && r.statut !== "Run annulé");
  const finis = runs.filter(r => actifs.indexOf(r) === -1);
  if (!runs.length) {
    $("#vue").innerHTML = barreService() + `<div class="vide">Aucun run pour toi pour l'instant.<br>Tu recevras une notification dès qu'on t'en attribue un.</div>`;
    return;
  }
  let html = barreService();
  if (actifs.length) {
    html += `<div class="titre-section">Prochain run</div>` + carteRunner(actifs[0], true);
    if (actifs.length > 1) html += `<div class="titre-section">Ensuite</div>` + actifs.slice(1).map(r => carteRunner(r, false)).join("");
  } else {
    html += `<div class="vide">Tous tes runs sont terminés 👏</div>`;
  }
  if (finis.length) html += `<details class="finis"><summary>Terminés et annulés (${finis.length})</summary>${finis.map(r => carteRunner(r, false)).join("")}</details>`;
  $("#vue").innerHTML = html;
}

function carteRunner(r, grande) {
  const annule = r.statut === "Run annulé";
  const idx = ETAPES.findIndex(e => e[0] === r.statut);
  const etapes = annule ? `<div class="rinfo"><b>Run annulé</b></div>` : `<div class="etapes">${ETAPES.map(([statut, libelle], i) =>
    `<button data-statut="${statut}" data-key="${esc(r.key)}" class="${i <= idx ? "fait" : i === idx + 1 ? "prochain" : ""}">${libelle}</button>`).join("")}</div>`;
  const quand = r.debutMs ? dans(r.debutMs) : "";
  return `<div class="rcarte ${grande ? "grande" : ""} ${annule ? "annule" : ""}">
    <div class="rheure">${esc(r.jour ? r.jour.slice(0, 3) : "")} ${esc(r.pu || "--:--")}${r.do ? `<small>→ ${esc(r.do)}</small>` : ""}
      ${quand ? `<span class="rdans">${esc(quand)}</span>` : ""}</div>
    <div class="rlieu">📍 ${esc(court(r.lieuPu) || "?")}${r.lieuPu ? `<a href="${esc(lienItineraire(r.lieuPu))}" target="_blank" rel="noopener">Itinéraire</a>` : ""}</div>
    <div class="rlieu">🏁 ${esc(court(r.lieuDo) || "?")}${r.lieuDo ? `<a href="${esc(lienItineraire(r.lieuDo))}" target="_blank" rel="noopener">Itinéraire</a>` : ""}</div>
    <div class="rinfo">🎤 <b>${esc(r.artistes.map(a => a.nom).join(" + "))}</b>${r.pax ? " · " + esc(r.pax) + " pers." : ""}</div>
    ${r.commentaire ? `<div class="rcom">💬 ${esc(r.commentaire)}</div>` : ""}
    ${etapes}
  </div>`;
}

async function changerStatut(key, statut) {
  const r = A.donnees.runs.find(x => x.key === key);
  if (!r || r.statut === statut) return;
  const avant = r.statut;
  r.statut = statut;
  rendre();
  envoyerPosition();
  const res = await ecrire("statut", { key: r.key, artistes: r.artistes, statut });
  if (!res.ok) r.statut = avant;
}

// ---------- Service et position du runner ----------
// Le navigateur ne donne la position que quand l'appli est ouverte à l'écran : envoi à chaque action,
// toutes les 2 min et au retour dans l'appli, seulement pendant le service.

const GEO = { minuteur: null, dernier: 0, erreur: "" };

function monEtat() {
  const r = A.donnees && A.moi && A.moi.runner && A.donnees.runners.find(x => x.nom === A.moi.runner);
  return r || { service: false, pause: false };
}

function barreService() {
  const e = monEtat();
  if (!e.service) {
    return `<div class="service hors"><div class="txt"><b>Hors service</b><small>Ta position n'est pas partagée.</small></div>
      <button class="bouton" data-service="1">▶️ Commencer mon service</button></div>`;
  }
  const pos = GEO.erreur ? "⚠️ " + GEO.erreur : GEO.dernier ? "📍 Position envoyée à " + heureCourte(new Date(GEO.dernier)) : "📍 Recherche de ta position…";
  return `<div class="service ${e.pause ? "pause" : "on"}"><div class="txt"><b>${e.pause ? "☕ En pause" : "🟢 En service"}</b><small>${esc(pos)}</small></div>
    <div class="ligne"><button class="bouton gris" data-pause="${e.pause ? "0" : "1"}">${e.pause ? "▶️ Reprendre" : "☕ Pause"}</button>
    <button class="bouton rouge" data-service="0">⏹ Fin</button></div></div>`;
}

function majBarreService() {
  const b = document.querySelector(".service");
  if (b) b.outerHTML = barreService();
}

function envoyerPosition() {
  if (!monEtat().service || !("geolocation" in navigator) || document.visibilityState !== "visible") return;
  navigator.geolocation.getCurrentPosition(p => {
    api("geoPosition", { lat: p.coords.latitude, lng: p.coords.longitude, precision: p.coords.accuracy }).then(res => {
      GEO.erreur = res.ok ? "" : res.message;
      if (res.ok) GEO.dernier = Date.now();
      majBarreService();
    }).catch(() => {});
  }, err => {
    GEO.erreur = err.code === 1 ? "Localisation refusée : autorise-la pour l'appli dans les réglages du téléphone." : "Position introuvable pour l'instant.";
    majBarreService();
  }, { enableHighAccuracy: true, maximumAge: 30000, timeout: 20000 });
}

function suivrePosition() {
  const actif = monEtat().service;
  if (actif && !GEO.minuteur) {
    GEO.minuteur = setInterval(envoyerPosition, (A.donnees.geoEnvoiSecondes || 120) * 1000);
    envoyerPosition();
  } else if (!actif && GEO.minuteur) {
    clearInterval(GEO.minuteur);
    GEO.minuteur = null;
    GEO.dernier = 0;
  }
}

async function changerService(actif) {
  if (!actif && !confirm("Terminer ton service ? Ta position ne sera plus partagée.")) return;
  await ecrire("geoService", { actif }, actif ? "Service commencé 🟢" : "Service terminé");
}

// ---------- Écran moi + notifications ----------

function etatNotifs() {
  if (!CFG.FIREBASE || !CFG.FIREBASE.apiKey) return "Les notifications ne sont pas encore configurées pour l'appli.";
  if (estIOS() && !estInstallee()) return "Sur iPhone, ajoute d'abord l'appli à l'écran d'accueil (bouton Partager ⬆️ puis « Sur l'écran d'accueil »), puis ouvre-la depuis l'icône.";
  if (!("Notification" in window) || !("serviceWorker" in navigator)) return "Ce navigateur ne gère pas les notifications.";
  if (Notification.permission === "granted") return localStorage.getItem("ead_push") ? "✅ Notifications activées sur cet appareil." : "Autorisées, enregistrement en cours…";
  if (Notification.permission === "denied") return "❌ Notifications bloquées : réautorise-les dans les réglages du téléphone pour cette appli.";
  return "Notifications pas encore activées sur cet appareil.";
}

function rendreMoi() {
  const roles = A.moi.roles.map(r => ({ runner: "Runner", loges: "Loges", dispatch: "Dispatch" }[r] || r)).join(", ");
  const installer = estInstallee() ? "" : `<div class="bloc"><b>📲 Installer l'appli</b><div class="info">${estIOS()
    ? "Safari : bouton Partager ⬆️ puis « Sur l'écran d'accueil »."
    : "Chrome : menu ⋮ puis « Installer l'application » (ou « Ajouter à l'écran d'accueil »)."}</div></div>`;
  $("#vue").innerHTML = `
    <div class="bloc moi"><h2>${esc(A.moi.nom)}</h2><div class="info">${esc(roles)}${A.moi.runner ? " · runner « " + esc(A.moi.runner) + " »" : ""}</div></div>
    ${installer}
    <div class="bloc moi"><b>🔔 Notifications</b><div class="info" id="mNotif">${esc(etatNotifs())}</div>
      <div class="ligne"><button class="bouton" id="mActiver">Activer</button><button class="bouton gris" id="mTester">Tester</button></div></div>
    <div class="bloc moi"><button class="bouton rouge" id="mSortir">Se déconnecter</button>
      <div class="info">${esc(CFG.FESTIVAL)}</div></div>`;
  $("#mActiver").onclick = async () => { await activerNotifs(false); rendreMoi(); };
  $("#mTester").onclick = async () => {
    const res = await api("testPush").catch(err => ({ ok: false, message: err.message }));
    toast(res.message || (res.ok ? "Envoyée" : "Échec"), !res.ok);
  };
  $("#mSortir").onclick = () => seDeconnecter(false);
}

// silencieux = au démarrage, sans demander la permission (le navigateur exige un geste de l'utilisateur pour la demander).
async function activerNotifs(silencieux) {
  const motif = etatNotifs();
  const possible = CFG.FIREBASE && CFG.FIREBASE.apiKey && window.firebase && "Notification" in window && "serviceWorker" in navigator &&
    !(estIOS() && !estInstallee());
  if (!possible) {
    if (!silencieux) toast(motif, true);
    return false;
  }
  try {
    const permission = silencieux ? Notification.permission : await Notification.requestPermission();
    if (permission !== "granted") {
      if (!silencieux) toast("Notifications refusées sur cet appareil.", true);
      return false;
    }
    if (!firebase.apps.length) firebase.initializeApp(CFG.FIREBASE);
    const messaging = firebase.messaging();
    const reg = await navigator.serviceWorker.ready;
    const jeton = await messaging.getToken({ vapidKey: CFG.VAPID_KEY, serviceWorkerRegistration: reg });
    if (!jeton) throw new Error("Firebase n'a pas donné de jeton.");
    if (jeton !== localStorage.getItem("ead_push") || !silencieux) {
      const res = await api("abonnerPush", { jeton });
      if (!res.ok) throw new Error(res.message);
      localStorage.setItem("ead_push", jeton);
    }
    if (!A.ecoutePush) {
      messaging.onMessage(p => {
        const n = p.notification || {};
        toast((n.title || "") + (n.body ? " · " + n.body : ""));
        rafraichir();
      });
      A.ecoutePush = true;
    }
    if (!silencieux) toast("Notifications activées 🔔");
    return true;
  } catch (err) {
    if (!silencieux) toast("Activation impossible : " + err.message, true);
    return false;
  }
}

// ---------- Événements ----------

document.addEventListener("click", e => {
  const onglet = e.target.closest("[data-onglet]");
  if (onglet) {
    A.onglet = onglet.dataset.onglet;
    localStorage.setItem("ead_onglet", A.onglet);
    dessinerOnglets();
    rendre();
    window.scrollTo(0, 0);
    return;
  }
  const statut = e.target.closest("[data-statut]");
  if (statut) { changerStatut(statut.dataset.key, statut.dataset.statut); return; }
  const service = e.target.closest("[data-service]");
  if (service) { changerService(service.dataset.service === "1"); return; }
  const pause = e.target.closest("[data-pause]");
  if (pause) ecrire("geoPause", { pause: pause.dataset.pause === "1" }, pause.dataset.pause === "1" ? "En pause ☕" : "De retour 🟢");
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  sonder();
  if (Date.now() - GEO.dernier > 60000) envoyerPosition();
});

window.App = { api, ecrire, toast, esc, court, jourFestival, parDebut };

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
if (A.jeton && A.moi) lancer();
else afficherConnexion();
