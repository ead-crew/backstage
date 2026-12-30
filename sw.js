// Service worker : appli utilisable avec un réseau faible + réception des notifications Firebase.
importScripts("config.js");

const CACHE = "ead-backstage-v44";
// Fonds de carte déjà vus : cache à part (il survit aux mises à jour de l'appli), borné pour ne pas remplir le téléphone.
const CACHE_TUILES = "ead-tuiles";
const TUILES_MAX = 600;
const FICHIERS = ["./", "index.html", "style.css", "config.js", "app.js", "donnees.js", "dispatch.js", "loges.js", "carte.js", "bureau.js", "fdr_equipe.js", "fdr.html", "fdr.js", "fdr.css", "terrain.js", "guide.js", "manifest.webmanifest",
  "vendor/leaflet/leaflet.js", "vendor/leaflet/leaflet.css", "vendor/leaflet/images/layers.png", "vendor/leaflet/images/layers-2x.png",
  "vendor/leaflet/images/marker-icon.png", "vendor/leaflet/images/marker-icon-2x.png", "vendor/leaflet/images/marker-shadow.png",
  // SDK Firebase hébergés (plus de dépendance à gstatic : l'appli démarre hors ligne dès la première visite)
  "vendor/firebase/firebase-app-compat.js", "vendor/firebase/firebase-messaging-compat.js", "vendor/firebase/firebase-auth-compat.js", "vendor/firebase/firebase-firestore-compat.js",
  "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];

const FB = self.APP_CONFIG && self.APP_CONFIG.FIREBASE;
if (FB && FB.apiKey) {
  importScripts("vendor/firebase/firebase-app-compat.js", "vendor/firebase/firebase-messaging-compat.js");
  firebase.initializeApp(FB);
  // Les messages avec un bloc « notification » sont affichés automatiquement par Firebase.
  firebase.messaging();
}

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(cles => Promise.all(cles.filter(k => k !== CACHE && k !== CACHE_TUILES).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Réseau d'abord (mises à jour visibles tout de suite), cache si pas de réseau. Les appels à Apps Script ne sont jamais mis en cache.
// « no-cache » : GitHub Pages laisse le navigateur garder ses fichiers 10 min, on redemande toujours s'ils ont changé.
// Fond de carte : le cache d'abord (rapide, marche sans réseau), sinon le réseau, puis on le garde. Les plus anciens partent au-delà de TUILES_MAX.
async function tuile(requete) {
  const cache = await caches.open(CACHE_TUILES);
  const connue = await cache.match(requete.url);
  if (connue) return connue;
  // Les images de carte partent en « no-cors » (réponse opaque, impossible à vérifier) : on redemande la tuile en « cors », que le serveur OSM autorise.
  const rep = await fetch(requete.url, { mode: "cors", referrerPolicy: "strict-origin-when-cross-origin" });
  if (rep.ok) {
    await cache.put(requete.url, rep.clone());
    const cles = await cache.keys();
    for (let i = 0; i < cles.length - TUILES_MAX; i++) await cache.delete(cles[i]);
  }
  return rep;
}

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method === "GET" && url.hostname === "tile.openstreetmap.org") {
    e.respondWith(tuile(e.request).catch(() => new Response("", { status: 504 })));
    return;
  }
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith(fetch(e.request, { cache: "no-cache" })
    .then(rep => {
      const copie = rep.clone();
      caches.open(CACHE).then(c => c.put(e.request, copie));
      return rep;
    })
    .catch(() => caches.match(e.request).then(r => {
      if (r) return r;
      // Seule une navigation retombe sur le shell : un script, une feuille de style ou une image manquants ne doivent pas
      // recevoir du HTML (erreur de syntaxe silencieuse), mais une vraie erreur réseau.
      if (e.request.mode === "navigate") return caches.match("index.html");
      return Response.error();
    })));
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  // Le serveur joint l'onglet à ouvrir (data.onglet, voir apiEnvoyerPush_) ; Firebase range ces données sous FCM_MSG.
  const d = e.notification.data || {};
  const donnees = (d.FCM_MSG && d.FCM_MSG.data) || d;
  const onglet = donnees.onglet || "";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(fenetres => {
    const ouverte = fenetres.find(f => f.url.startsWith(self.registration.scope));
    if (ouverte) {
      if (onglet) ouverte.postMessage({ type: "ouvrir-onglet", onglet });
      return ouverte.focus();
    }
    return self.clients.openWindow(self.registration.scope + (onglet ? "?onglet=" + encodeURIComponent(onglet) : ""));
  }));
});
