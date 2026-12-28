/* EAD Backstage : connexion, onglets par rôle, synchro avec Apps Script, écrans runner / loges / moi, notifications. */
const CFG = self.APP_CONFIG;
const VERSION = "2026.12.28-h";
// Runs dont un changement de statut est en cours d'envoi : un second clic pendant l'envoi est ignoré.
const STATUTS_EN_ENVOI = new Set();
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

const BUREAU_PREPA = ["president", "creation-rider", "admin"];
const ROLES_HORS_MEDIA = ["president", "creation-rider", "admin", "dispatch-run", "loges", "cuisine", "runner"];
// Rôles qui voient les contacts des artistes (FDR comprise) : même liste que la capacité « fdr » d'Api_Roles.gs.
const ROLES_AVEC_CONTACTS_FDR = ["loges", "dispatch-run", "creation-rider", "president", "admin"];
const ONGLETS = [
  { cle: "accueil", roles: [...BUREAU_PREPA, "dispatch-run"], icone: "🏠", nom: "Accueil" },
  { cle: "artistes", roles: BUREAU_PREPA, icone: "🎤", nom: "Artistes" },
  { cle: "inventaire", roles: ["creation-rider", "admin"], icone: "📦", nom: "Inventaire" },
  { cle: "todo", roles: ["creation-rider", "admin"], icone: "📝", nom: "Todo" },
  { cle: "comptes", roles: ["admin"], icone: "🔑", nom: "Comptes" },
  { cle: "runs", roles: ["runner"], icone: "🚐", nom: "Mes runs" },
  { cle: "dispatch", roles: ["dispatch-run", "admin"], icone: "🗂️", nom: "Dispatch" },
  { cle: "loges", roles: ["loges", "cuisine", "president", "creation-rider", "dispatch-run", "admin"], icone: "🎪", nom: "Loges" },
  { cle: "media", roles: ["media", "admin"], icone: "📸", nom: "Arrivées" },
  { cle: "exports", roles: ["loges", "dispatch-run", "creation-rider", "president", "cuisine", "admin"], icone: "🖨️", nom: "Exports" },
  // Bon de commande : ouvert depuis la page Exports (pas d'onglet à lui), page de bureau.js.
  { cle: "commande", roles: ["creation-rider", "admin"], icone: "🧾", nom: "Bon de commande", masque: true },
  // Timeline : tous les rôles sauf le média, qui ne voit que les arrivées. Carte (positions en direct) : dispatch, admin, loges, runners
  // (capacités « timeline » et « carte », Api_Roles.gs).
  { cle: "timeline", roles: ROLES_HORS_MEDIA, icone: "🎶", nom: "Timeline" },
  { cle: "carte", roles: ["admin", "dispatch-run", "loges", "runner"], icone: "🗺️", nom: "Carte" },
  { cle: "moi", roles: null, icone: "👤", nom: "Moi" }
];
const ETAPES = [["En Route", "🚗 En route"], ["Artiste OK", "🙋 Artiste OK"], ["Terminé", "✅ Terminé"]];

// ---------- Outils ----------

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
// Valeur d'un href : seuls les schémas attendus passent (https, tel, sms, mailto, WhatsApp). Un « javascript: » ou « data: » venu
// d'une donnée saisie (Sheet, rider, lien de service) devient « # » au lieu d'un lien exécutable. Déjà échappé pour l'HTML.
function urlSure(url) {
  const u = String(url == null ? "" : url).trim();
  return /^(https:\/\/|tel:|sms:|mailto:|whatsapp:)/i.test(u) ? esc(u) : "#";
}
function court(lieu) { return String(lieu || "").replace(/^[^\p{L}\p{N}]+/u, "").trim(); }
// Lien WhatsApp (format international sans « + ») : « 06 12 34 56 78 » est un numéro français, « 00 » vaut « + ».
function whatsapp(tel) {
  let n = String(tel || "").trim().replace(/[^\d+]/g, "");
  if (n.startsWith("00")) n = "+" + n.slice(2);
  if (/^0\d{9}$/.test(n)) n = "+33" + n.slice(1);
  n = n.replace(/\D/g, "");
  return n.length >= 9 ? "https://wa.me/" + n : "";
}
// Message bref (3 s). Une erreur (ko) reste affichée jusqu'à ce qu'on la ferme (✕) : un statut ou un envoi raté ne doit pas
// passer inaperçu pendant qu'on a les yeux sur la route. Si « reessai » (fonction) est fourni, un bouton « Réessayer » le rappelle.
function toast(texte, ko, reessai) {
  const t = $("#toast");
  // Un message de succès n'efface pas une erreur encore à l'écran.
  if (!ko && t.className === "ko" && t.style.display !== "none") return;
  t.className = ko ? "ko" : "";
  t.textContent = "";
  const span = document.createElement("span");
  span.textContent = texte;
  t.appendChild(span);
  toast.reessai = typeof reessai === "function" ? reessai : null;
  if (ko) {
    if (toast.reessai) {
      const b = document.createElement("button");
      b.dataset.toastReessayer = "1";
      b.textContent = "Réessayer";
      t.appendChild(b);
    }
    const x = document.createElement("button");
    x.dataset.toastFermer = "1";
    x.setAttribute("aria-label", "Fermer le message d'erreur");
    x.textContent = "✕";
    t.appendChild(x);
  }
  t.setAttribute("role", ko ? "alert" : "status");
  t.style.display = ko ? "flex" : "block";
  clearTimeout(toast.t);
  if (!ko) toast.t = setTimeout(() => (t.style.display = "none"), 3000);
}
document.addEventListener("click", e => {
  const c = e.target.closest && e.target.closest("#toast button");
  if (!c) return;
  const t = $("#toast");
  const rejouer = c.dataset.toastReessayer ? toast.reessai : null;
  t.style.display = "none";
  if (rejouer) rejouer();
});

// File d'envois : pastille visible tant que des écritures Firestore n'ont pas été confirmées par le serveur, ou hors ligne.
function majFileEnvois(e) {
  let p = $("#file-envois");
  if (!p) {
    p = document.createElement("div");
    p.id = "file-envois";
    p.setAttribute("role", "status");
    document.body.appendChild(p);
  }
  const n = e.enAttente || 0;
  if (!n && e.enLigne) { p.style.display = "none"; return; }
  p.className = e.enLigne ? "" : "hors";
  p.textContent = (e.enLigne ? "📤 " : "📵 Hors ligne · ") + (n ? n + (n > 1 ? " envois en attente" : " envoi en attente") : "rien en attente");
  p.style.display = "block";
}
// donnees.js signale chaque changement (écriture lancée/confirmée, réseau perdu/retrouvé).
if (window.Donnees) Donnees.surEtat(majFileEnvois);
function etat(texte, ko) {
  const e = $("#etat");
  if (e) { e.textContent = texte; e.className = "etat" + (ko ? " ko" : ""); }
}
// Heures toujours en 24 h (jamais AM/PM), quelle que soit la langue du téléphone.
function heureCourte(d) { return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }); }
// Saisie d'heure « HH:MM » : « 1930 » devient « 19:30 ». Les champs concernés portent l'attribut data-h24.
function formaterHeure24(champ) {
  const chiffres = champ.value.replace(/\D/g, "").slice(0, 4);
  champ.value = chiffres.length > 2 ? chiffres.slice(0, 2) + ":" + chiffres.slice(2) : chiffres;
}
document.addEventListener("input", e => { if (e.target.matches && e.target.matches("[data-h24]")) formaterHeure24(e.target); });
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

// Serveur occupé (verrou pris par une autre écriture, « occupe: true ») : rien n'a été écrit, on renvoie la même requête
// jusqu'à 3 fois avec une attente croissante (et un peu aléatoire pour ne pas se retrouver à plusieurs au même instant).
const REESSAIS_OCCUPE = 3;

async function api(action, params, essai) {
  essai = essai || 0;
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
  if (json.occupe && essai < REESSAIS_OCCUPE) {
    etat("⏳ Serveur occupé, nouvel essai… (" + (essai + 1) + "/" + REESSAIS_OCCUPE + ")", true);
    await new Promise(r => setTimeout(r, 1500 * (essai + 1) + Math.random() * 1000));
    return api(action, params, essai + 1);
  }
  if (json.secours && typeof json.secours === "object") majSecours(json.secours);
  return json;
}

// ---------- Mode secours (Secours_Serveur.gs) ----------
// Quand l'admin l'active, tout le monde passe par l'API (Apps Script + fiches) : plus de lecture Firestore, riders en lecture seule.
// Le serveur renvoie l'état dans chaque réponse « poll » et « moi » : il est donc connu en moins de 15 s.

const PANNE = { dernier: 0 };

function secoursActif() {
  return !!(A.secours && A.secours.actif);
}

function majSecours(s) {
  const avant = A.secours;
  A.secours = s;
  if (s.actif) A.panne = false;
  afficherSecours();
  if (!avant && s.actif) arreterRunsFirestore(); // premier état connu : secours déjà actif, on coupe les écoutes démarrées au lancement
  if (!avant || avant.actif === s.actif) {
    if (avant && avant.retour !== s.retour && A.onglet === "moi" && $("#vue")) rendreMoi();
    return;
  }
  if (s.actif) arreterRunsFirestore();
  else demarrerRunsFirestore();
  rendre();
}

function afficherSecours() {
  const el = $("#secours");
  if (!el) return;
  const s = A.secours;
  const admin = A.moi && A.moi.roles.indexOf("admin") !== -1;
  let html = "";
  if (s && s.actif && s.retour) {
    html = "🔄 Retour à la normale en cours : les modifications sont fermées quelques minutes.";
  } else if (s && s.actif) {
    html = "🆘 Mode secours : les mises à jour arrivent toutes les " + (CFG.POLL_SECONDES || 15) + " s et les riders sont en lecture seule.";
  } else if (A.panne && admin) {
    html = `⚠️ Firestore ne répond plus. <button class="bouton" data-onglet="moi">Ouvrir le mode secours</button>`;
  }
  el.innerHTML = html;
  el.className = html ? "secours" + (s && s.actif ? "" : " panne") : "";
}

// Appelé pour chaque erreur Firestore : un quota atteint, ou un service injoignable alors que le téléphone a du réseau,
// préviennent le serveur (qui alerte les admins, au plus une fois par 10 min).
function signalerPanneFirestore(err) {
  const code = String((err && err.code) || "");
  const quota = code.indexOf("resource-exhausted") !== -1;
  const injoignable = code.indexOf("unavailable") !== -1 || code.indexOf("deadline-exceeded") !== -1;
  if (!A.jeton || (!quota && !(injoignable && navigator.onLine)) || secoursActif()) return;
  if (Date.now() - PANNE.dernier < 600000) return;
  PANNE.dernier = Date.now();
  A.panne = true;
  afficherSecours();
  // Si l'API répond, le réseau est bon : le problème vient bien de Firestore.
  api("secoursSignaler", { message: code }).catch(() => {});
}
Donnees.surErreur(signalerPanneFirestore);

async function basculerSecours(activer) {
  const bouton = $("#mSecoursBtn");
  if (bouton) bouton.disabled = true;
  try {
    const res = activer ? await api("secoursActiver", { raison: A.panne ? "Firestore ne répond plus" : "" }) : await api("secoursDesactiver");
    toast(res.ok ? (activer ? "Mode secours activé pour tout le monde" : res.secours && res.secours.actif ? "Retour à la normale en cours…" : "Retour à la normale terminé") : res.message, !res.ok);
  } catch (err) {
    toast("Mode secours : " + err.message, true);
  }
  if (A.onglet === "moi") rendreMoi();
}

function blocSecours() {
  if (A.moi.roles.indexOf("admin") === -1) return "";
  const s = A.secours || {};
  const synchro = s.derniereSynchro ? "Dernière synchro réussie (Firestore → fiches) : " + heureCourte(new Date(s.derniereSynchro)) + ". Le mode secours ne vaut que si les fiches sont à jour."
    : "Aucune synchro Firestore → fiches enregistrée.";
  const etat = s.actif && s.retour ? "🔄 Retour à la normale en cours : les fiches sont recopiées dans Firestore."
    : s.actif ? "🆘 Actif depuis " + heureCourte(new Date(s.depuis)) + (s.par ? " (" + s.par + ")" : "") + (s.raison ? " : " + s.raison : "") + "."
    : "Désactivé : l'appli utilise Firestore.";
  const bouton = s.retour ? "" : s.actif ? `<button class="bouton" id="mSecoursBtn" data-secours="0">↩️ Revenir à la normale</button>`
    : `<button class="bouton rouge" id="mSecoursBtn" data-secours="1">🆘 Activer le mode secours</button>`;
  return `<div class="bloc moi"><b>🆘 Mode secours</b><div class="info">${esc(etat)}</div><div class="info">${esc(synchro)}</div>
    <div class="ligne">${bouton}</div></div>`;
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
    toast("Pas envoyé : " + err.message, true, () => ecrire(action, params, messageOk));
    etat("⚠ Hors ligne", true);
    return { ok: false };
  } finally {
    A.enCours--;
    await rafraichir();
  }
}

// ---------- Base Firestore (connexion par jeton, lot 1) ----------

// Le jeton Firebase dure une heure côté serveur : on le renouvelle 10 min avant l'échéance, à la demande.
const FS = { db: null, expire: 0, enCours: null };
const FS_MARGE_MS = 10 * 60000;
let ETAT_BASE = "";

// Base Firestore ouverte avec le jeton du compte, ou null si Firebase n'est pas configuré ou si le jeton n'est pas délivré.
async function firestoreOuvert() {
  if (FS.db && Date.now() < FS.expire) return FS.db;
  if (FS.enCours) return FS.enCours;
  FS.enCours = (async () => {
    if (!CFG.FIREBASE || !CFG.FIREBASE.apiKey || !window.firebase || !firebase.auth || !firebase.firestore) return null;
    if (!firebase.apps.length) firebase.initializeApp(CFG.FIREBASE);
    let jeton = null;
    try {
      const rep = await api("jetonFirebase");
      if (rep.ok && rep.jetonFirebase) jeton = rep.jetonFirebase;
    } catch (err) {
      jeton = null; // hors ligne : on passe par la session déjà ouverte sur ce téléphone
    }
    if (jeton) {
      try {
        await firebase.auth().signInWithCustomToken(jeton);
        FS.db = Donnees.ouvrir();
        FS.expire = Date.now() + 3600000 - FS_MARGE_MS;
        return FS.db;
      } catch (err) {
        // connexion impossible sans réseau : même repli
      }
    }
    const session = await sessionFirebase();
    if (!session) return null;
    // Session persistée : la base s'ouvre sans réseau. On retentera le jeton dans une minute.
    FS.db = Donnees.ouvrir();
    FS.expire = Date.now() + 60000;
    return FS.db;
  })();
  try {
    return await FS.enCours;
  } finally {
    FS.enCours = null;
  }
}

// Session Firebase déjà ouverte sur ce téléphone (lue dans le stockage local, sans réseau). Attend la fin de la restauration.
function sessionFirebase() {
  return new Promise(resolve => {
    let arret = null;
    arret = firebase.auth().onAuthStateChanged(u => {
      if (arret) arret();
      resolve(u);
    });
  });
}

// Test de liaison pour l'écran Moi : lit la collection « lieux », autorisée à tout rôle connecté.
async function etatBaseFirestore() {
  try {
    const db = await firestoreOuvert();
    if (!db) return "⚠️ Pas encore reliée : le serveur n'a pas délivré de jeton Firebase (vérifie la propriété FIREBASE_SA_JSON).";
    // Le média n'a aucune lecture Firestore (firestore.rules) : on ne teste pas la lecture pour lui.
    if (!A.moi.roles.some(r => ROLES_HORS_MEDIA.includes(r))) return "✅ Base connectée · accès limité aux arrivées.";
    const snap = await db.collection("lieux").limit(1).get();
    if (!snap.metadata.fromCache) Donnees.compter(snap.size);
    const cache = Donnees.etat().persistance === "active" ? "actif" : Donnees.etat().persistance;
    return "✅ Base connectée · lecture autorisée" + (snap.empty ? " (base encore vide)." : ".") + " Cache hors ligne : " + cache + ".";
  } catch (err) {
    return "⚠️ Base : " + err.message;
  }
}

// Vrai s'il reste des modifications non envoyées (Firestore les garde sur le téléphone jusqu'au retour du réseau).
async function ecrituresEnAttente() {
  if (!CFG.FIREBASE || !CFG.FIREBASE.apiKey || !window.firebase || !firebase.firestore) return false;
  if (!firebase.apps.length) firebase.initializeApp(CFG.FIREBASE);
  return Donnees.ecritureEnAttente();
}

// Déconnexion volontaire : refusée tant qu'il reste des modifications non envoyées (le cache local les emporterait).
async function demanderDeconnexion() {
  const bouton = $("#mSortir");
  if (bouton) bouton.disabled = true;
  try {
    if (await ecrituresEnAttente()) {
      toast("Des modifications attendent d'être envoyées : reconnecte-toi au réseau, puis réessaie.", true);
      return;
    }
    seDeconnecter(false);
  } catch (err) {
    toast("Déconnexion : " + err.message, true);
  } finally {
    if (bouton) bouton.disabled = false;
  }
}

async function deconnecterFirestore() {
  FS.db = null;
  FS.expire = 0;
  if (window.firebase && firebase.apps && firebase.apps.length && firebase.auth) {
    await firebase.auth().signOut().catch(() => {});
  }
  // Le cache local appartient au compte : il part avec la déconnexion (refusé si des écritures attendent).
  const vide = await Donnees.effacerLocal().catch(() => false);
  if (!vide) console.warn("Cache local conservé : des écritures attendent encore le réseau.");
}

// ---------- Connexion ----------

function afficherConnexion(message) {
  $("#racine").innerHTML = `
    <div class="connexion"><form id="fConnexion">
      <h1>🚐 EAD Backstage</h1>
      <p>${esc(CFG.FESTIVAL)} · runs et loges</p>
      <input id="cNom" placeholder="Ton prénom" autocomplete="username" required>
      <input id="cCode" placeholder="Code personnel" autocapitalize="characters" autocorrect="off" spellcheck="false" autocomplete="current-password" type="password" required>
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
      const res = await api("connexion", { nom: $("#cNom").value, code: $("#cCode").value, appareil: idAppareil() });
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

// Identifiant aléatoire de cet appareil, gardé même après déconnexion. Le serveur s'en sert pour que des essais de code ratés
// venus d'ailleurs ne bloquent pas les appareils déjà connus du compte (Api_Comptes.gs). Il n'ouvre aucun accès à lui seul.
function idAppareil() {
  let id = localStorage.getItem("ead_appareil");
  if (!id || !/^[\w-]{20,64}$/.test(id)) {
    const octets = new Uint8Array(24);
    crypto.getRandomValues(octets);
    id = Array.from(octets, o => o.toString(16).padStart(2, "0")).join("");
    try { localStorage.setItem("ead_appareil", id); } catch (e) { /* stockage plein : identifiant valable pour cette connexion seulement */ }
  }
  return id;
}

const GARDER_A_LA_DECONNEXION = ["ead_appareil", "ead_dernier_nom"];

function seDeconnecter(expiree) {
  // Le jeton de notification part avec la déconnexion (le serveur désabonne l'appareil du compte) ; api() lit le jeton de session tout de suite.
  if (A.jeton && !expiree) api("deconnexion", { push: localStorage.getItem("ead_push") || "" }).catch(() => {});
  // Tout ce que l'appli garde sur le téléphone (cache de la carte, lieux, arrivées, onglets…) part avec la session : un téléphone
  // partagé ne montre rien du compte précédent. Seuls restent l'identifiant d'appareil et le dernier prénom saisi.
  // ead_push doit disparaître sinon le compte suivant sur ce téléphone n'est jamais réabonné.
  Object.keys(localStorage).filter(k => k.indexOf("ead_") === 0 && !GARDER_A_LA_DECONNEXION.includes(k)).forEach(k => localStorage.removeItem(k));
  Object.assign(A, { jeton: null, moi: null, donnees: null, onglet: "", secours: null, panne: false });
  ETAT_BASE = "";
  arreterRunsFirestore();
  deconnecterFirestore();
  clearInterval(A.minuteur);
  clearInterval(GEO.minuteur);
  GEO.minuteur = null;
  fermerConduite();
  arreterGps();
  Terrain.reinitialiser();
  if (window.Loges && Loges.arreter) Loges.arreter();
  if (window.Dispatch) Dispatch.fermer();
  if (window.Carte) Carte.fermer();
  if (window.Bureau) Bureau.fermer();
  if (window.Guide) Guide.fermer();
  afficherConnexion(expiree ? "Session expirée, reconnecte-toi." : "");
}

// ---------- Structure ----------

function ongletsVisibles() {
  return ONGLETS.filter(o => !o.roles || (A.moi && o.roles.some(r => A.moi.roles.indexOf(r) !== -1)));
}

function lancer() {
  $("#racine").innerHTML = `
    <div class="entete"><span class="titre">🚐 EAD Backstage</span>
      <nav class="onglets" id="onglets"></nav>
      <span id="etat" class="etat">…</span>
      <button class="recharger" data-recharger="1" title="Recharger l'appli" aria-label="Recharger l'appli">⟳</button></div>
    <div id="secours"></div>
    <main id="vue"></main>`;
  const visibles = ongletsVisibles();
  if (!visibles.some(o => o.cle === A.onglet)) A.onglet = visibles[0].cle;
  dessinerOnglets();
  afficherSecours();
  localStorage.removeItem("ead_test_firestore"); // ancien réglage du mode test : les runs viennent de Firestore pour tout le monde
  if (A.donnees) rendre();
  else $("#vue").innerHTML = `<div class="vide">Chargement…</div>`;
  rafraichir();
  demarrerRunsFirestore();
  clearInterval(A.minuteur);
  A.minuteur = setInterval(sonder, (CFG.POLL_SECONDES || 15) * 1000);
  // Le guide de démarrage s'ouvre une fois, quand la réactivation silencieuse des notifications est passée (pour ne pas proposer ce qui est déjà fait).
  activerNotifs(true).catch(() => {}).then(() => { if (window.Guide) Guide.proposer(); });
}

function dessinerOnglets() {
  // L'onglet Exports reste allumé quand on est dans le bon de commande (ouvert depuis Exports).
  $("#onglets").innerHTML = ongletsVisibles().filter(o => !o.masque).map(o =>
    `<button data-onglet="${o.cle}" class="${o.cle === A.onglet || (o.cle === "exports" && A.onglet === "commande") ? "actif" : ""}"><b>${o.icone}</b>${esc(o.nom)}</button>`).join("");
}

function rendre() {
  if (!A.donnees || !$("#vue")) return;
  if (A.onglet !== "dispatch" && window.Dispatch) Dispatch.fermer();
  if (A.onglet !== "loges" && window.Loges) Loges.fermer();
  if (A.onglet !== "carte" && window.Carte) Carte.fermer();
  if (A.onglet !== "timeline" && A.onglet !== "media" && window.Terrain) Terrain.fermer();
  if (window.Bureau && !Bureau.pages.includes(A.onglet)) Bureau.fermer();
  if (window.Bureau && Bureau.pages.includes(A.onglet)) Bureau.rendre($("#vue"), A.onglet);
  else if (A.onglet === "runs") rendreRunner();
  else if (A.onglet === "loges") Loges.rendre($("#vue"), A.donnees);
  else if (A.onglet === "exports") rendreExports();
  else if (A.onglet === "timeline") Terrain.rendreTimeline($("#vue"));
  else if (A.onglet === "media") Terrain.rendreMedia($("#vue"));
  else if (A.onglet === "carte") Carte.rendre($("#vue"));
  else if (A.onglet === "dispatch") Dispatch.rendre($("#vue"), A.donnees, A.presence || []);
  else rendreMoi();
  rendreConduite();
}

// ---------- Écran runner ----------

// Les runs du runner viennent de Firestore (écoute en direct, cache hors ligne). Repli sur l'API tant que Firestore n'a
// rien livré (base non configurée, jeton refusé) et pendant le mode secours.
let RUNS_FS_STOP = null;
let CONTACTS_STOP = null; // écoute des téléphones (collection contacts)
let CONTACTS_TEL = {};    // identifiant artiste -> téléphone
function runsFirestoreActifs() {
  return !secoursActif() && Array.isArray(A.runsFs);
}

// Runs du runner affichés : Firestore, sinon API.
function runsDuRunner() {
  if (runsFirestoreActifs()) return A.runsFs.filter(r => r.runner === A.moi.runner);
  return A.donnees.runs.filter(r => r.runner === A.moi.runner);
}

// Document Firestore -> forme attendue par l'écran runner (mêmes noms que l'API).
function runFsVersApp(d) {
  return {
    key: d.id,
    jour: d.jour || "",
    pu: d.pu || "",
    do: d.do || "",
    lieuPu: d.lieuPu || "",
    lieuDo: d.lieuDo || "",
    pax: d.pax ? String(d.pax) : "",
    statut: d.statut || "",
    statutAuto: !!d.statutAuto,       // statut passé par le GPS (bouton Annuler, mention « auto » au dispatch)
    statutAvant: d.statutAvant || "",
    runner: d.runner || "",
    commentaire: d.commentaire || "",
    artistes: (d.artistes || []).map(a => ({ nom: a.nom || "", sheet: a.sheet || "", idArtiste: a.idArtiste || "" })),
    debutMs: d.date && d.date.toMillis ? d.date.toMillis() : null
  };
}

// Écoute en direct des runs du runner dans Firestore. Les règles ne donnent que ses propres runs.
async function demarrerRunsFirestore() {
  if (secoursActif() || !A.moi || !A.moi.runner || RUNS_FS_STOP) return;
  try {
    const db = await firestoreOuvert();
    if (!db || RUNS_FS_STOP) return;
    RUNS_FS_STOP = Donnees.ecouter(db.collection("runs").where("runner", "==", A.moi.runner), snap => {
      A.runsFs = snap.documents.map(runFsVersApp);
      if (A.onglet === "runs") rendre();
      rendreConduite();
    }, err => toast("Runs Firestore : " + err.message, true));
    if (!CONTACTS_STOP) CONTACTS_STOP = Donnees.ecouter(db.collection("contacts"), snap => {
      CONTACTS_TEL = {};
      snap.documents.forEach(c => { if (c.tel) CONTACTS_TEL[c.id] = c.tel; });
      if (A.onglet === "runs") rendre();
      rendreConduite();
    }, err => toast("Téléphones : " + err.message, true));
  } catch (err) {
    toast("Runs Firestore : " + err.message, true);
  }
}

function arreterRunsFirestore() {
  if (RUNS_FS_STOP) RUNS_FS_STOP();
  RUNS_FS_STOP = null;
  A.runsFs = null;
  if (CONTACTS_STOP) CONTACTS_STOP();
  CONTACTS_STOP = null;
  CONTACTS_TEL = {};
}

// Numéro français 06… vers la forme internationale +336… (pour tel: et sms:).
function telInternational(tel) {
  const c = String(tel).replace(/[^\d+]/g, "");
  if (c.startsWith("00")) return "+" + c.slice(2);
  if (c.startsWith("0")) return "+33" + c.slice(1);
  return c.startsWith("+") ? c : "+" + c;
}

const ICONE_SMS = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z"/></svg>';
const ICONE_TEL = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M6.6 10.8c1.4 2.8 3.8 5.1 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.1.4 2.3.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1C10.6 21 3 13.4 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.3.2 2.5.6 3.6.1.3 0 .7-.2 1L6.6 10.8z"/></svg>';

// Une ligne par artiste. En mode test, si le numéro est connu : message et appel WhatsApp à droite.
// Toutes les communications passent par WhatsApp. WhatsApp n'a pas de lien qui lance directement un appel :
// le lien ouvre la conversation, et l'appel se lance depuis l'icône d'appel de WhatsApp.
function lignesArtistes(r, annule) {
  return r.artistes.map(a => {
    const tel = runsFirestoreActifs() && !annule ? CONTACTS_TEL[a.idArtiste] : "";
    const lien = tel ? "https://wa.me/" + telInternational(tel).replace(/^\+/, "") : "";
    const actions = lien ? `<span class="actions">` +
      `<a class="ico" href="${urlSure(lien)}" target="_blank" rel="noopener" aria-label="Message WhatsApp à ${esc(a.nom)}" title="Message WhatsApp">${ICONE_SMS}</a>` +
      `<a class="ico" href="${urlSure(lien)}" target="_blank" rel="noopener" aria-label="Appel WhatsApp à ${esc(a.nom)}" title="Appel WhatsApp">${ICONE_TEL}</a>` +
      `</span>` : "";
    // Photo, nom et drapeau (artiste non français) : repérer la bonne personne au pick-up (terrain.js).
    return `<div class="rartiste"><span class="rinfo">${Terrain.avatarHtml(a)} <b>${esc(a.nom)}</b> <span data-t-flag="${esc(a.idArtiste || "")}">${Terrain.drapeauHtml(a.idArtiste || "")}</span></span>${actions}</div>`;
  }).join("");
}

// Le statut est écrit dans Firestore ; Apps Script le reporte dans la fiche (tout de suite, ou au passage des 5 min).
// opts.auto : changement fait par le GPS (marqué « statutAuto », avec le statut d'avant pour le bouton Annuler).
// Renvoie true quand l'écriture est confirmée (ou gardée sur le téléphone hors ligne), false sinon.
async function changerStatutFs(key, statut, opts) {
  opts = opts || {};
  const r = (A.runsFs || []).find(x => x.key === key);
  if (!r || r.statut === statut) return false;
  const db = await firestoreOuvert().catch(() => null);
  if (!db) { toast("Firestore non connecté : statut non enregistré", true); return false; }
  // On n'attend pas le serveur : hors ligne, l'écriture reste sur le téléphone et part au retour du réseau.
  // L'écran se met à jour tout de suite (le cache local compte la modification).
  // aSynchroniserSheet : Apps Script reportera le statut dans la fiche (tout de suite, ou au passage des 5 min).
  Donnees.mettreAJour("runs/" + key, { statut, statutMajPar: A.moi.runner, statutMajLe: new Date().toISOString(), aSynchroniserSheet: true,
    statutAuto: !!opts.auto, statutAvant: opts.auto ? opts.avant || r.statut : "" }).then(
    () => {
      if (!opts.auto) toast("Statut enregistré : " + statut);
      // Demande immédiate de synchro vers la fiche. Hors ligne ou en erreur, le passage des 5 min rattrape.
      api("synchroRun", { key }).catch(() => {});
      // Un runner qui part sur un run n'est plus en pause (comme dans l'API).
      if ((statut === "En Route" || statut === "Artiste OK") && monEtat().pause) {
        api("geoPause", { pause: false }).then(() => rafraichir()).catch(() => {});
      }
      envoyerPosition();
    },
    err => toast("Statut NON enregistré (" + statut + ") : " + err.message, true, () => changerStatutFs(key, statut, opts))
  );
  if (!navigator.onLine) toast("Hors ligne : statut gardé sur le téléphone, envoi au retour du réseau");
  return true;
}

// Point d'entrée de terrain.js : même chemin que les boutons (Firestore, sinon API en mode secours).
function appliquerStatut(key, statut, opts) {
  return runsFirestoreActifs() ? changerStatutFs(key, statut, opts) : changerStatut(key, statut, opts);
}

// Revenir à une étape précédente demande confirmation (un appui par erreur ne doit pas défaire un run).
function demanderStatut(key, statut) {
  const r = runsDuRunner().find(x => x.key === key);
  if (!r || r.statut === statut) return;
  const rang = s => ETAPES.findIndex(e => e[0] === s);
  if (rang(statut) < rang(r.statut) && !confirm("Revenir à « " + statut + " » ? Le run repasse à une étape précédente pour tout le monde.")) return;
  if (statut === "En Route") departRun(key, statut);
  else appliquerStatut(key, statut);
}

// « Départ » : le runner passe en service (fin de la pause ou début du service si besoin), le run passe « En Route »
// et le mode conduite s'ouvre tout de suite.
async function departRun(key, statut) {
  const e = monEtat();
  if (!e.service) await ecrire("geoService", { actif: true });
  else if (e.pause) await ecrire("geoPause", { pause: false });
  if (!monEtat().service || monEtat().pause) { toast("Impossible de passer en service : réessaie.", true); return; }
  const ok = await appliquerStatut(key, statut);
  if (ok === false) return;
  if (monEtat().service && !monEtat().pause) ouvrirConduite();
}

function rendreRunner() {
  const d = A.donnees;
  if (!A.moi.runner) {
    $("#vue").innerHTML = `<div class="vide">Ton compte n'est relié à aucun runner.<br>Demande au dispatch de remplir la colonne « Runner » de ton compte.</div>`;
    return;
  }
  const runs = runsDuRunner().sort(parDebut);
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
  Terrain.hydrater($("#vue"));
}

// Vol ou train noté dans le commentaire du run (« Vol AF1234 », « Train 6201 ») : même règle que dispatch.js et Exports_Fdr.gs.
const RE_TRANSPORT = /\b(vol|flight|train)\s*[:#]?\s*((?:[A-Z]{2}|[A-Z]\d|\d[A-Z])\s?\d{1,4}|\d{3,5})\b/i;
function transportDe(commentaire) {
  const m = String(commentaire || "").match(RE_TRANSPORT);
  if (!m) return null;
  const vol = /^(vol|flight)$/i.test(m[1]);
  const num = m[2].replace(/\s+/g, "").toUpperCase();
  return { vol, num,
    url: vol ? "https://www.flightaware.com/live/flight/" + encodeURIComponent(num) : "https://www.google.com/search?q=" + encodeURIComponent("train " + num + " SNCF retard") };
}
function lienTransport(t) {
  return `<div class="rlieu">${t.vol ? "✈️ Vol" : "🚆 Train"} ${esc(t.num)}<a href="${urlSure(t.url)}" target="_blank" rel="noopener">Vérifier les retards</a></div>`;
}

// « J'arrive » : proposé en « Artiste OK » vers le festival, seulement à moins de 3 km. L'alerte part seule à 1 km (GPS) ;
// le bouton sert de secours et se grise dès que la notification est partie, quelle qu'en soit la source.
const ARRIVEES = new Set(JSON.parse(localStorage.getItem("ead_arrivees") || "[]"));
function marquerArrivee(key) {
  if (!key || ARRIVEES.has(key)) return;
  ARRIVEES.add(key);
  localStorage.setItem("ead_arrivees", JSON.stringify(Array.from(ARRIVEES).slice(-30)));
  rendre();
}

function boutonArrive(r, annule) {
  if (annule || r.statut !== "Artiste OK" || r.lieuDo !== A.donnees.lieuFestival || !A.moi.runner) return "";
  if (ARRIVEES.has(r.key)) return `<button class="bouton gros-arrive" disabled>✅ Notification d'arrivée envoyée</button>`;
  if (!Terrain.procheDuFestival()) return "";
  return `<button class="bouton gros-arrive" data-j-arrive="${esc(r.key)}">🚐 J'arrive</button>`;
}

function carteRunner(r, grande) {
  const annule = r.statut === "Run annulé";
  const idx = ETAPES.findIndex(e => e[0] === r.statut);
  // Deux boutons : « Départ » (= En Route) et « Terminé ». « Artiste OK » passe seul avec le GPS ;
  // un lien discret permet de le mettre à la main si le GPS ne marche pas.
  const BOUTONS = [["En Route", "🚗 Départ"], ["Terminé", "✅ Terminé"]];
  const etapes = annule ? `<div class="rinfo"><b>Run annulé</b></div>` : `<div class="rinfo">Statut : <b>${esc(r.statut)}</b></div>
    <div class="etapes">${BOUTONS.map(([statut, libelle]) => {
      const i = ETAPES.findIndex(e => e[0] === statut);
      return `<button data-statut="${statut}" data-key="${esc(r.key)}" class="${i <= idx ? "fait" : i === idx + 1 || statut === "Terminé" && idx === 1 ? "prochain" : ""}">${libelle}</button>`;
    }).join("")}</div>
    ${r.statut === "En Route" ? `<div class="rinfo"><a href="#" data-statut="Artiste OK" data-key="${esc(r.key)}">Mettre « Artiste OK » à la main (GPS en panne)</a></div>` : ""}`;
  const quand = r.debutMs ? dans(r.debutMs) : "";
  return `<div class="rcarte ${grande ? "grande" : ""} ${annule ? "annule" : ""}">
    <div class="rheure">${esc(r.jour ? r.jour.slice(0, 3) : "")} ${esc(r.pu || "--:--")}${r.do ? `<small>→ ${esc(r.do)}</small>` : ""}
      ${quand ? `<span class="rdans">${esc(quand)}</span>` : ""}</div>
    <div class="rlieu">📍 ${esc(court(r.lieuPu) || "?")}${r.lieuPu ? `<a href="${urlSure(lienItineraire(r.lieuPu))}" target="_blank" rel="noopener">Itinéraire</a>` : ""}</div>
    <div class="rlieu">🏁 ${esc(court(r.lieuDo) || "?")}${r.lieuDo ? `<a href="${urlSure(lienItineraire(r.lieuDo))}" target="_blank" rel="noopener">Itinéraire</a>` : ""}</div>
    ${lignesArtistes(r, annule)}
    ${r.pax ? `<div class="rinfo">👥 ${esc(r.pax)} pers.</div>` : ""}
    ${transportDe(r.commentaire) ? lienTransport(transportDe(r.commentaire)) : ""}
    ${r.commentaire ? `<div class="rcom">💬 ${esc(r.commentaire)}</div>` : ""}
    ${etapes}
    ${boutonArrive(r, annule)}
    ${annule ? "" : Terrain.badgeAuto(r)}
  </div>`;
}

// Mode secours : l'API ne garde pas l'indicateur « auto » ; terrain.js se souvient du statut d'avant sur le téléphone.
async function changerStatut(key, statut, opts) {
  const r = A.donnees.runs.find(x => x.key === key);
  if (!r || r.statut === statut || STATUTS_EN_ENVOI.has(key)) return false;
  STATUTS_EN_ENVOI.add(key);
  const avant = r.statut;
  r.statut = statut;
  rendre();
  let ok = false;
  try {
    const res = await ecrire("statut", { key: r.key, artistes: r.artistes, statut });
    if (!res.ok) r.statut = avant;
    ok = !!res.ok;
    if (res.repris) toast("Pause terminée : tu es de nouveau en service 🟢");
    envoyerPosition();
    return ok;
  } finally {
    STATUTS_EN_ENVOI.delete(key);
  }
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
  return `<div class="service ${e.pause ? "pause" : "on"}"><div class="txt"><b>${e.pause ? "☕ En pause" : "🟢 En service"}</b><small>${esc(textePosition())}</small></div>
    <div class="ligne">${e.pause ? "" : `<button class="bouton" data-conduite="1">🚗 Conduite</button>`}
    <button class="bouton gris" data-pause="${e.pause ? "0" : "1"}">${e.pause ? "▶️ Reprendre" : "☕ Pause"}</button>
    <button class="bouton rouge" data-service="0">⏹ Fin</button></div></div>`;
}

function textePosition() {
  return GEO.erreur ? "⚠️ " + GEO.erreur : GEO.dernier ? "📍 Position envoyée à " + heureCourte(new Date(GEO.dernier)) : "📍 Recherche de ta position…";
}

function majBarreService() {
  const b = document.querySelector("#vue .service");
  if (b) b.outerHTML = barreService();
  rendreConduite();
}

function envoyerPosition() {
  if (!monEtat().service || !("geolocation" in navigator) || document.visibilityState !== "visible") return;
  navigator.geolocation.getCurrentPosition(transmettrePosition, erreurPosition,
    { enableHighAccuracy: true, maximumAge: 30000, timeout: 20000 });
}

function transmettrePosition(p) {
  api("geoPosition", { lat: p.coords.latitude, lng: p.coords.longitude, precision: p.coords.accuracy }).then(res => {
    GEO.erreur = res.ok ? "" : res.message;
    if (res.ok) GEO.dernier = Date.now();
    if (res.ok && res.alerte) marquerArrivee(res.alerte.run);
    majBarreService();
  }).catch(() => {});
}

function erreurPosition(err) {
  GEO.erreur = err.code === 1 ? "Localisation refusée : autorise-la pour l'appli dans les réglages du téléphone." : "Position introuvable pour l'instant.";
  majBarreService();
}

// ---------- Mode conduite : téléphone sur support, écran allumé, position suivie en continu ----------

const CONDUITE = { ouvert: false, verrou: null, suivi: null, dernierEnvoi: 0 };

async function garderEcranAllume() {
  if (!CONDUITE.ouvert || CONDUITE.verrou || document.visibilityState !== "visible" || !("wakeLock" in navigator)) return;
  try {
    CONDUITE.verrou = await navigator.wakeLock.request("screen");
    CONDUITE.verrou.addEventListener("release", () => { CONDUITE.verrou = null; rendreConduite(); });
  } catch (err) {
    CONDUITE.verrou = null;
  }
  rendreConduite();
}

function ouvrirConduite() {
  CONDUITE.ouvert = true;
  CONDUITE.dernierEnvoi = 0;
  garderEcranAllume();
  demarrerGps();
  rendreConduite();
}

// Un seul suivi GPS pour toute l'appli, tant que le runner est en service et que l'appli est ouverte :
// il nourrit les statuts automatiques et le mode conduite automatique (terrain.js) et, en mode conduite, l'envoi de la position.
function demarrerGps() {
  if (CONDUITE.suivi !== null || !("geolocation" in navigator)) return;
  CONDUITE.suivi = navigator.geolocation.watchPosition(p => {
    if (window.Terrain) Terrain.surPosition(p);
    if (!CONDUITE.ouvert || Date.now() - CONDUITE.dernierEnvoi < (A.donnees.geoConduiteSecondes || 45) * 1000) return;
    CONDUITE.dernierEnvoi = Date.now();
    transmettrePosition(p);
  }, erreurPosition, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
}

function arreterGps() {
  if (CONDUITE.suivi !== null) navigator.geolocation.clearWatch(CONDUITE.suivi);
  CONDUITE.suivi = null;
}

function fermerConduite() {
  CONDUITE.ouvert = false;
  if (CONDUITE.verrou) CONDUITE.verrou.release().catch(() => {});
  CONDUITE.verrou = null;
  const el = document.getElementById("conduite");
  if (el) el.remove();
}

function rendreConduite() {
  if (!CONDUITE.ouvert) return;
  const e = monEtat();
  if (!e.service || e.pause) { fermerConduite(); return; }
  let el = document.getElementById("conduite");
  if (!el) {
    el = document.createElement("div");
    el.id = "conduite";
    document.body.appendChild(el);
  }
  const runs = runsDuRunner().filter(r => r.statut !== "Terminé" && r.statut !== "Run annulé").sort(parDebut);
  const ecran = !("wakeLock" in navigator) ? "⚠️ Ce téléphone ne peut pas garder l'écran allumé tout seul : désactive la mise en veille automatique."
    : CONDUITE.verrou ? "🔆 L'écran reste allumé." : "Touche l'écran pour le garder allumé.";
  el.innerHTML = `<div class="conduite-tete"><b>🚗 Mode conduite</b><button class="bouton gris" data-conduite="0">Quitter</button></div>
    <div class="conduite-etat"><small>${esc(ecran)}</small><small>${esc(textePosition())}</small></div>
    ${runs.length ? carteRunner(runs[0], true) : `<div class="vide">Aucun run en cours.</div>`}`;
  Terrain.hydrater(el);
}

function suivrePosition() {
  const actif = monEtat().service;
  if (actif && !GEO.minuteur) {
    GEO.minuteur = setInterval(envoyerPosition, (A.donnees.geoEnvoiSecondes || 120) * 1000);
    envoyerPosition();
    if (A.moi.runner) Terrain.demarrer();
  } else if (!actif && GEO.minuteur) {
    clearInterval(GEO.minuteur);
    GEO.minuteur = null;
    GEO.dernier = 0;
  }
  if (actif && A.moi.roles.indexOf("runner") !== -1) demarrerGps();
  else arreterGps();
}

async function changerService(actif) {
  if (!actif && !confirm("Terminer ton service ? Ta position ne sera plus partagée.")) return;
  await ecrire("geoService", { actif }, actif ? "Service commencé 🟢" : "Service terminé");
}

// Secours sans GPS : alerte l'arrivée (loges, cuisine, media, dispatch, admin). Une seule alerte par run côté serveur.
async function envoyerJArrive(bouton) {
  const key = bouton.dataset.jArrive;
  bouton.disabled = true;
  const res = await ecrire("jArrive", {});
  if (res.ok && !/pas encore ouvertes/.test(res.message || "")) marquerArrivee(key);
  else if (!res.ok) bouton.disabled = false;
}

// ---------- Partage WhatsApp (admin) ----------

// Message prérempli pour le groupe WhatsApp : WhatsApp n'accepte pas l'envoi automatique, l'admin choisit le groupe puis envoie.
function messageGroupe() {
  const jour = (A.donnees.runs || []).filter(r => r.statut !== "Run annulé" && r.debutMs && r.debutMs > Date.now() - 3600000)
    .sort(parDebut).slice(0, 15);
  const lignes = jour.map(r => `• ${r.pu || "--:--"} ${court(r.lieuPu)} → ${court(r.lieuDo)} · ${r.artistes.map(a => a.nom).join(" + ")} · ${r.runner || "à attribuer"}`);
  return `🚐 ${CFG.FESTIVAL} : prochains runs\n` + (lignes.length ? lignes.join("\n") : "Aucun run à venir.") +
    `\n\nAppli : ${location.origin}${location.pathname}`;
}

function partagerWhatsApp() {
  const texte = $("#mPartageTexte") ? $("#mPartageTexte").value : messageGroupe();
  window.open("https://wa.me/?text=" + encodeURIComponent(texte), "_blank", "noopener");
}

function blocPartageAdmin() {
  if (A.moi.roles.indexOf("admin") === -1) return "";
  return `<div class="bloc moi"><b>💬 Partager dans le groupe WhatsApp</b>
    <div class="info">Message prérempli : tu choisis le groupe dans WhatsApp puis tu envoies (l'envoi automatique n'est pas possible gratuitement).</div>
    <textarea id="mPartageTexte" rows="6" style="width:100%">${esc(messageGroupe())}</textarea>
    <div class="ligne"><button class="bouton" data-partage-wa="1">Partager dans le groupe</button></div></div>`;
}

// Heure de début des notifications (admin) : rien ne part avant.
function blocNotifsDebut() {
  if (A.moi.roles.indexOf("admin") === -1) return "";
  return `<div class="bloc moi"><b>⏱️ Début des notifications</b>
    <div class="info" id="mDebutInfo">Chargement…</div>
    <div class="ligne"><input type="datetime-local" id="mDebut"><button class="bouton gris" id="mDebutOk">Enregistrer</button></div></div>`;
}

// L'écran Moi se redessine à chaque rafraîchissement : la valeur est lue une seule fois, puis gardée.
let NOTIFS_DEBUT = null;

async function chargerNotifsDebut(forcer) {
  if (!$("#mDebutInfo")) return;
  if (!NOTIFS_DEBUT || forcer) NOTIFS_DEBUT = await api("notifsReglage").catch(() => ({ ok: false }));
  const res = NOTIFS_DEBUT;
  if (!$("#mDebutInfo")) return;
  if (!res.ok) { $("#mDebutInfo").textContent = "Indisponible hors ligne."; NOTIFS_DEBUT = null; return; }
  const d = new Date(res.debutMs);
  $("#mDebutInfo").textContent = (res.ouvertes ? "Ouvertes depuis le " : "Ouverture le ") + d.toLocaleString("fr-FR", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) + ".";
  const p = n => String(n).padStart(2, "0");
  $("#mDebut").value = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
  $("#mDebutOk").onclick = async () => {
    const r = await ecrire("notifsReglage", { debut: $("#mDebut").value }, "Début des notifications enregistré");
    if (r.ok) { NOTIFS_DEBUT = r; if (A.onglet === "moi") rendreMoi(); }
  };
}

// ---------- Écran moi + notifications ----------

function etatNotifs() {
  if (!CFG.FIREBASE || !CFG.FIREBASE.apiKey) return "Les notifications ne sont pas encore configurées pour l'appli.";
  if (estIOS() && !estInstallee()) return "Sur iPhone, ajoute d'abord l'appli à l'écran d'accueil (bouton Partager ⬆️ puis « Sur l'écran d'accueil »), puis ouvre-la depuis l'icône.";
  if (!("Notification" in window) || !("serviceWorker" in navigator)) return "Ce navigateur ne gère pas les notifications.";
  if (Notification.permission === "granted" && localStorage.getItem("ead_push")) return "✅ Notifications activées sur cet appareil.";
  if (Notification.permission === "denied") return "❌ Notifications bloquées : réautorise-les dans les réglages du téléphone pour cette appli.";
  const erreur = localStorage.getItem("ead_push_erreur");
  if (erreur) return "⚠️ Dernier essai d'activation : " + erreur;
  return "Notifications pas encore activées sur cet appareil : appuie sur « Activer ».";
}

function rendreMoi() {
  const texteSaisi = $("#mPartageTexte") ? $("#mPartageTexte").value : "";
  const roles = A.moi.roles.map(r => ({ runner: "Runner", loges: "Loges", "dispatch-run": "Dispatch", president: "Président", "creation-rider": "Création rider", cuisine: "Cuisine", media: "Média", admin: "Admin" }[r] || r)).join(", ");
  const installer = `<div class="bloc"><b>🧭 Guide de démarrage</b><div class="info">Installer l'appli, autoriser les notifications et la localisation, pas à pas.</div>
    <div class="ligne"><button class="bouton gris" id="mGuide">Ouvrir le guide</button></div></div>`;
  $("#vue").innerHTML = `
    <div class="bloc moi"><h2>${esc(A.moi.nom)}</h2><div class="info">${esc(roles)}${A.moi.runner ? " · runner « " + esc(A.moi.runner) + " »" : ""}</div></div>
    ${installer}
    ${blocSecours()}
    <div class="bloc moi"><b>🔔 Notifications</b><div class="info" id="mNotif">${esc(etatNotifs())}</div>
      <div class="ligne"><button class="bouton" id="mActiver">Activer</button><button class="bouton gris" id="mTester">Tester</button></div>
      <label class="b-check"><input type="checkbox" id="mDiscret" ${A.moi.notifsDiscretes ? "checked" : ""}> Notifications discrètes : rien de lisible sur l'écran verrouillé</label>
      <div class="info">Le texte devient « Nouvelle notification » ; le détail est dans l'appli.</div></div>
    ${blocNotifsDebut()}
    ${blocPartageAdmin()}
    ${ongletsVisibles().some(o => o.cle === "exports") ? `<div class="bloc moi"><b>🖨️ Documents à imprimer</b>
      <div class="info">FDR, riders, repas et plaques : onglet Exports.</div>
      <div class="ligne"><button class="bouton gris" data-onglet="exports">Ouvrir les exports</button></div></div>` : ""}
    <div class="bloc moi"><b>🗄️ Base de données</b><div class="info" id="mBase">${esc(ETAT_BASE || "Appuie sur « Tester » pour vérifier la liaison avec la base.")}</div>
      <div class="info">📊 Lectures facturées aujourd'hui sur ce téléphone : <b>${Donnees.lectures()}</b> (quota gratuit : 50 000 par jour pour tout le projet).</div>
      <div class="ligne"><button class="bouton gris" id="mBaseTester">Tester</button></div></div>
    <div class="bloc moi"><b>🛠️ Ça bugge ?</b><div class="info">Recharge l'appli en effaçant les fichiers gardés sur le téléphone (tes runs et ta connexion sont conservés).</div>
      <div class="ligne"><button class="bouton gris" data-recharger="complet">⟳ Recharger complètement</button></div></div>
    <div class="bloc moi"><button class="bouton rouge" id="mSortir">Se déconnecter</button>
      <div class="info">${esc(CFG.FESTIVAL)} · version ${esc(VERSION)}</div></div>`;
  if (texteSaisi && $("#mPartageTexte")) $("#mPartageTexte").value = texteSaisi;
  chargerNotifsDebut();
  const bSecours = $("#mSecoursBtn");
  if (bSecours) bSecours.onclick = () => {
    const activer = bSecours.dataset.secours === "1";
    if (activer && !confirm("Activer le mode secours pour TOUT LE MONDE ? L'appli passera par les fiches Google Sheets (riders en lecture seule).")) return;
    if (!activer && !confirm("Revenir à la normale ? Les fiches seront recopiées dans Firestore avant de rouvrir les modifications.")) return;
    basculerSecours(activer);
  };
  $("#mGuide").onclick = () => {
    if (!window.Guide) { toast("Guide indisponible : recharge l'appli (⟳).", true); return; }
    Guide.ouvrir().catch(err => toast("Guide : " + err.message, true));
  };
  $("#mActiver").onclick = async () => { await activerNotifs(false); rendreMoi(); };
  $("#mDiscret").onchange = async e => {
    const actif = e.target.checked;
    try {
      const res = await api("notifsDiscret", { actif });
      if (!res.ok) throw new Error(res.message || "Refusé");
      A.moi.notifsDiscretes = actif;
      localStorage.setItem("ead_moi", JSON.stringify(A.moi));
      toast(actif ? "Notifications discrètes activées" : "Notifications détaillées rétablies");
    } catch (err) {
      e.target.checked = !actif;
      toast("Réglage impossible : " + err.message, true);
    }
  };
  // Pas de lecture automatique : l'écran Moi se redessine à chaque rafraîchissement, et une lecture Firestore toutes les 15 s consommerait le quota gratuit.
  $("#mBaseTester").onclick = async () => {
    $("#mBase").textContent = "Test en cours…";
    ETAT_BASE = await etatBaseFirestore();
    if ($("#mBase")) $("#mBase").textContent = ETAT_BASE;
  };
  $("#mTester").onclick = async () => {
    if (!localStorage.getItem("ead_push") && !(await activerNotifs(false))) { rendreMoi(); return; }
    const res = await api("testPush").catch(err => ({ ok: false, message: err.message }));
    toast(res.ok ? "Envoyée : elle doit apparaître dans quelques secondes." : res.message || "Échec", !res.ok);
  };
  $("#mSortir").onclick = () => demanderDeconnexion();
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
      // Appli ouverte : Firebase n'affiche rien tout seul, l'appli montre l'alerte elle-même.
      messaging.onMessage(p => {
        const n = p.notification || {};
        alerteEnDirect(n.title || "EAD Backstage", n.body || "");
        rafraichir();
      });
      A.ecoutePush = true;
    }
    localStorage.removeItem("ead_push_erreur");
    if (!silencieux) toast("Notifications activées 🔔");
    return true;
  } catch (err) {
    localStorage.setItem("ead_push_erreur", err.message || String(err));
    if (!silencieux) toast("Activation impossible : " + err.message, true);
    return false;
  }
}

// ---------- Texte des runs d'un artiste (à copier dans un mail) et exports à imprimer ----------

async function ouvrirTexteRuns(sheet, langue) {
  langue = langue || localStorage.getItem("ead_texte_langue") || "fr";
  localStorage.setItem("ead_texte_langue", langue);
  let p = document.getElementById("texte-runs");
  if (!p) {
    p = document.createElement("aside");
    p.id = "texte-runs";
    p.className = "panneau";
    document.body.appendChild(p);
  }
  const fermer = `<button class="bouton gris" data-texte-fermer>Fermer</button>`;
  p.hidden = false;
  p.innerHTML = `<h3>Texte des runs</h3><div class="info">Chargement…</div><div class="actions">${fermer}</div>`;
  const res = await api("texteRuns", { sheet, langue }).catch(err => ({ ok: false, message: err.message }));
  if (p.hidden) return;
  if (!res.ok) {
    p.innerHTML = `<h3>Texte des runs</h3><div class="alertes">${esc(res.message)}</div><div class="actions">${fermer}</div>`;
    return;
  }
  p.innerHTML = `<h3>Runs de ${esc(res.artiste)}</h3>
    <div class="jours">${[["fr", "🇫🇷 Français"], ["en", "🇬🇧 English"]].map(([l, nom]) =>
      `<button data-texte-langue="${l}" data-sheet="${esc(sheet)}" class="${l === langue ? "actif" : ""}">${nom}</button>`).join("")}</div>
    <textarea id="texte-runs-zone" rows="16">${esc(res.texte)}</textarea>
    <div class="info">Tu peux retoucher le texte avant de le copier.</div>
    <div class="actions"><button class="bouton" data-texte-copier>📋 Copier</button>${fermer}</div>`;
}

async function copierTexteRuns() {
  const zone = document.getElementById("texte-runs-zone");
  try {
    await navigator.clipboard.writeText(zone.value);
  } catch (err) {
    zone.select();
    document.execCommand("copy");
  }
  toast("Copié : colle-le dans ton mail ✉️");
}

// Page Exports : un bouton par document. Les FDR et riders se limitent à un artiste, ou à un jour, selon la portée choisie.
function rendreExports() {
  const d = A.donnees || { artistes: [], jours: [] };
  const sheet = localStorage.getItem("ead_exp_sheet") || "";
  const jour = localStorage.getItem("ead_exp_jour") || "";
  const artistes = (d.artistes || []).slice().sort((a, b) => a.nom.localeCompare(b.nom));
  const carte = (titre, detail, boutons) => `<div class="bloc moi"><b>${titre}</b><div class="info">${detail}</div><div class="ligne">${boutons}</div></div>`;
  $("#vue").innerHTML = `
    <h2 class="b-titre">Exports</h2>
    <div class="bloc moi"><b>Portée des FDR et des riders</b>
      <div class="info">Un artiste précis, ou tous les artistes d'un jour (un seul document, une page par artiste). L'artiste prime sur le jour.</div>
      <div class="deux"><label>Artiste<select id="x-sheet"><option value="">— tous —</option>${artistes.map(a => `<option value="${esc(a.sheet)}" ${a.sheet === sheet ? "selected" : ""}>${esc(a.nom)}</option>`).join("")}</select></label>
      <label>Jour<select id="x-jour"><option value="">tous</option>${(d.jours || []).map(j => `<option value="${esc(j.cle)}" ${j.cle === jour ? "selected" : ""}>${esc(j.cle)}</option>`).join("")}</select></label></div></div>
    ${A.moi.roles.some(r => ROLES_AVEC_CONTACTS_FDR.includes(r)) ? carte("📋 Feuilles de route (FDR)", "Document bilingue FR/EN : horaires, runs, hôtel, repas, invités, contacts.", `<button class="bouton" data-export="exportFdr" data-portee="1">Générer les FDR</button>`) : ""}
    ${carte("📦 Riders papier", "Produits par catégorie, matériel compris, avec case à cocher.", `<button class="bouton" data-export="exportRiders" data-portee="1">Générer les riders</button>`)}
    ${carte("🍽️ Repas par jour", "Une page par jour, régimes et allergies en rouge.", `<button class="bouton" data-export="exportRepas">Repas</button>`)}
    ${ongletsVisibles().some(o => o.cle === "commande") ? carte("🧾 Bon de commande", "Produits des riders à commander, par fournisseur : filtres, copie, Google Doc / PDF ou Google Sheet.", `<button class="bouton" data-onglet="commande">Ouvrir le bon de commande</button>`) : ""}
    ${carte("🚗 Plaques d'immatriculation", "Véhicules des artistes et des runners, une page par jour.", `<button class="bouton" data-export="exportImmat">Plaques</button>`)}
    <div class="bloc moi" id="mExports"><div class="info">Un Google Doc et un PDF sont créés dans le dossier « Exports » du Drive.</div></div>`;
  $("#x-sheet").onchange = e => localStorage.setItem("ead_exp_sheet", e.target.value);
  $("#x-jour").onchange = e => localStorage.setItem("ead_exp_jour", e.target.value);
}

// Récap FDR bilingue d'un artiste (panneau du dispatch), à copier ou à transformer en document.
async function ouvrirRecapFdr(sheet) {
  let p = document.getElementById("recap-fdr");
  if (!p) {
    p = document.createElement("aside");
    p.id = "recap-fdr";
    p.className = "panneau";
    document.body.appendChild(p);
  }
  const fermer = `<button class="bouton gris" data-recap-fermer>Fermer</button>`;
  p.hidden = false;
  p.innerHTML = `<h3>Récap FDR</h3><div class="info">Chargement…</div><div class="actions">${fermer}</div>`;
  const res = await api("recapFdr", { sheet }).catch(err => ({ ok: false, message: err.message }));
  if (p.hidden) return;
  if (!res.ok) { p.innerHTML = `<h3>Récap FDR</h3><div class="alertes">${esc(res.message)}</div><div class="actions">${fermer}</div>`; return; }
  p.innerHTML = `<h3>FDR de ${esc(res.artiste)}</h3>
    <textarea id="recap-fdr-zone" rows="20">${esc(res.texte)}</textarea>
    <div class="info" id="recap-fdr-sortie">Tu peux retoucher le texte avant de le copier. Le document complet se génère aussi en un clic.</div>
    <div class="actions"><button class="bouton" data-recap-copier>📋 Copier</button>
      <button class="bouton gris" data-recap-doc="${esc(sheet)}">📄 Document FDR</button>${fermer}</div>`;
}

async function lancerExport(action, bouton) {
  const sortie = document.getElementById(bouton.closest("aside") ? "recap-fdr-sortie" : "mExports");
  const params = {};
  if (bouton.dataset.portee) {
    const s = document.getElementById("x-sheet"), j = document.getElementById("x-jour");
    if (s && s.value) params.sheet = s.value; else if (j && j.value) params.jour = j.value;
  }
  if (bouton.dataset.recapDoc) params.sheet = bouton.dataset.recapDoc;
  bouton.disabled = true;
  sortie.textContent = "⏳ Création du document (quelques secondes)…";
  const res = await api(action, params).catch(err => ({ ok: false, message: err.message }));
  bouton.disabled = false;
  sortie.innerHTML = res.ok
    ? `<b>${esc(res.nom)}</b><div class="ligne"><a class="bouton" href="${urlSure(res.pdf)}" target="_blank" rel="noopener">📄 PDF à imprimer</a>
      <a class="bouton gris" href="${urlSure(res.doc)}" target="_blank" rel="noopener">✏️ Google Doc</a></div>`
    : "⚠️ " + esc(res.message || "Échec");
}

// Complet : vide le cache du service worker et demande sa mise à jour avant de recharger (connexion et données gardées).
async function rechargerAppli(complet) {
  if (complet) {
    toast("Rechargement complet…");
    try {
      if (window.caches) await Promise.all((await caches.keys()).map(k => caches.delete(k)));
      const reg = "serviceWorker" in navigator && await navigator.serviceWorker.getRegistration();
      if (reg) await reg.update();
    } catch (err) { /* on recharge quand même */ }
  }
  location.reload();
}

// Alerte affichée en haut de l'écran quand une notification arrive appli ouverte ; reste jusqu'au « OK ».
function alerteEnDirect(titre, corps) {
  let pile = document.getElementById("alertes");
  if (!pile) {
    pile = document.createElement("div");
    pile.id = "alertes";
    document.body.appendChild(pile);
  }
  const el = document.createElement("div");
  el.className = "alerte-direct";
  el.innerHTML = `<div class="txt"><b>${esc(titre)}</b>${corps ? `<span>${esc(corps)}</span>` : ""}</div>
    <button class="bouton" data-alerte-ok>OK</button>`;
  pile.prepend(el);
  while (pile.children.length > 3) pile.lastChild.remove();
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
  bip();
}

// Le navigateur n'autorise le son qu'après un premier geste : le contexte audio est débloqué au premier toucher.
function debloquerSon() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return;
  if (!A.audio) A.audio = new Ctx();
  if (A.audio.state === "suspended") A.audio.resume().catch(() => {});
}

function bip() {
  if (!A.audio || A.audio.state !== "running") return;
  const t = A.audio.currentTime;
  [0, 0.18].forEach(decalage => {
    const o = A.audio.createOscillator();
    const g = A.audio.createGain();
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.2, t + decalage);
    g.gain.exponentialRampToValueAtTime(0.001, t + decalage + 0.15);
    o.connect(g).connect(A.audio.destination);
    o.start(t + decalage);
    o.stop(t + decalage + 0.15);
  });
}

// ---------- Événements ----------

document.addEventListener("pointerdown", debloquerSon, { passive: true });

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
  if (statut) {
    e.preventDefault();
    demanderStatut(statut.dataset.key, statut.dataset.statut);
    return;
  }
  const arrive = e.target.closest("[data-j-arrive]");
  if (arrive) { envoyerJArrive(arrive); return; }
  const partage = e.target.closest("[data-partage-wa]");
  if (partage) { partagerWhatsApp(); return; }
  const service = e.target.closest("[data-service]");
  if (service) { changerService(service.dataset.service === "1"); return; }
  const pause = e.target.closest("[data-pause]");
  if (pause) { ecrire("geoPause", { pause: pause.dataset.pause === "1" }, pause.dataset.pause === "1" ? "En pause ☕" : "De retour 🟢"); return; }
  const recharge = e.target.closest("[data-recharger]");
  if (recharge) { rechargerAppli(recharge.dataset.recharger === "complet"); return; }
  const texteRuns = e.target.closest("[data-texte-runs]");
  if (texteRuns) { ouvrirTexteRuns(texteRuns.dataset.texteRuns); return; }
  const langue = e.target.closest("[data-texte-langue]");
  if (langue) { ouvrirTexteRuns(langue.dataset.sheet, langue.dataset.texteLangue); return; }
  if (e.target.closest("[data-texte-copier]")) { copierTexteRuns(); return; }
  if (e.target.closest("[data-texte-fermer]")) { document.getElementById("texte-runs").hidden = true; return; }
  const exporter = e.target.closest("[data-export]");
  if (exporter) { lancerExport(exporter.dataset.export, exporter); return; }
  const recapFdr = e.target.closest("[data-recap-fdr]");
  if (recapFdr) { ouvrirRecapFdr(recapFdr.dataset.recapFdr); return; }
  const recapDoc = e.target.closest("[data-recap-doc]");
  if (recapDoc) { lancerExport("exportFdr", recapDoc); return; }
  if (e.target.closest("[data-recap-fermer]")) { document.getElementById("recap-fdr").hidden = true; return; }
  if (e.target.closest("[data-recap-copier]")) {
    const zone = document.getElementById("recap-fdr-zone");
    (navigator.clipboard ? navigator.clipboard.writeText(zone.value) : Promise.reject()).catch(() => { zone.select(); document.execCommand("copy"); }).then(() => toast("Copié 📋"), () => {});
    return;
  }
  const alerteOk = e.target.closest("[data-alerte-ok]");
  if (alerteOk) { alerteOk.closest(".alerte-direct").remove(); return; }
  const conduite = e.target.closest("[data-conduite]");
  if (conduite) {
    if (conduite.dataset.conduite === "1") ouvrirConduite();
    else { Terrain.conduiteQuittee(); fermerConduite(); } // quitté à la main : ne se rouvre pas seul pendant ce trajet
    return;
  }
  if (e.target.closest("#conduite")) garderEcranAllume();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  sonder();
  garderEcranAllume();
  if (Date.now() - GEO.dernier > 60000) envoyerPosition();
});

window.App = {
  api, ecrire, toast, esc, urlSure, court, jourFestival, parDebut, whatsapp, heureCourte, firestoreOuvert, secoursActif,
  moi: () => A.moi,
  donnees: () => A.donnees,
  // Pour terrain.js (statuts automatiques, mode conduite automatique)
  redessiner: () => rendre(),
  marquerArrivee,
  donneesFestival: () => (A.donnees && A.donnees.lieuFestival) || "",
  runsRunner: () => (A.moi && A.moi.runner && A.donnees ? runsDuRunner() : []),
  appliquerStatut,
  serviceActif: () => !!(A.donnees && monEtat().service),
  enPause: () => !!monEtat().pause,
  conduiteOuverte: () => CONDUITE.ouvert,
  ouvrirConduite,
  rafraichir,
  aRole: (...roles) => !!(A.moi && roles.some(r => A.moi.roles.indexOf(r) !== -1)),
  aller: cle => { A.onglet = cle; localStorage.setItem("ead_onglet", cle); dessinerOnglets(); rendre(); window.scrollTo(0, 0); }
};

if ("serviceWorker" in navigator) {
  // Nouvelle version publiée sur GitHub : le nouveau service worker prend la main. On ne recharge JAMAIS tout seul (un runner
  // en pleine saisie perdrait son écran) : un bandeau propose « Recharger », à toi de choisir le bon moment.
  const avaitUnWorker = !!navigator.serviceWorker.controller;
  let prevenu = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!avaitUnWorker || prevenu) return;
    prevenu = true;
    const bandeau = document.createElement("div");
    bandeau.className = "maj-dispo";
    bandeau.innerHTML = `<span>🆕 Nouvelle version disponible.</span><button class="bouton" data-recharger="1">Recharger</button>`;
    document.body.appendChild(bandeau);
  });
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).catch(() => {});
  // Clic sur une notification alors que l'appli est déjà ouverte : le service worker demande d'ouvrir l'onglet concerné.
  navigator.serviceWorker.addEventListener("message", e => {
    if (e.data && e.data.type === "ouvrir-onglet") ouvrirOngletDemande(e.data.onglet);
  });
}

// Ouvre l'onglet demandé par une notification, s'il existe et si le compte y a droit (sinon on ne change rien).
function ouvrirOngletDemande(cle) {
  if (!A.moi || !ongletsVisibles().some(o => o.cle === cle)) return;
  A.onglet = cle;
  localStorage.setItem("ead_onglet", cle);
  dessinerOnglets();
  rendre();
}

// Appli ouverte depuis une notification (« ?onglet=runs ») : l'adresse est nettoyée, l'onglet est choisi au démarrage.
const ONGLET_DEMANDE = new URLSearchParams(location.search).get("onglet");
if (ONGLET_DEMANDE) history.replaceState(null, "", location.pathname + location.hash);
// Lien magique WhatsApp (« #lien=… ») : le jeton est dans le fragment, qui n'est jamais envoyé à un serveur ni lu par l'aperçu
// de WhatsApp. Il est retiré de l'adresse tout de suite, puis échangé une seule fois contre une session.
const LIEN_MAGIQUE = (location.hash.match(/[#&]lien=([\w-]{32,128})/) || [])[1] || "";
if (LIEN_MAGIQUE) history.replaceState(null, "", location.pathname + location.search);
if (LIEN_MAGIQUE) {
  $("#racine").innerHTML = `<div class="connexion"><p>Connexion…</p></div>`;
  api("connexionLien", { lien: LIEN_MAGIQUE, appareil: idAppareil() }).then(res => {
    if (!res.ok) throw new Error(res.message);
    A.jeton = res.token;
    A.moi = res.utilisateur;
    localStorage.setItem("ead_jeton", A.jeton);
    localStorage.setItem("ead_moi", JSON.stringify(A.moi));
    localStorage.setItem("ead_dernier_nom", res.utilisateur.nom);
    lancer();
  }).catch(err => {
    if (A.jeton && A.moi) lancer();
    else afficherConnexion(err.message + " Utilise ton identifiant et ton code.");
  });
} else if (A.jeton && A.moi) {
  if (ONGLET_DEMANDE && ongletsVisibles().some(o => o.cle === ONGLET_DEMANDE)) A.onglet = ONGLET_DEMANDE;
  lancer();
} else afficherConnexion();
