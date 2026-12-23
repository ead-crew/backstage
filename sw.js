// Service worker : appli utilisable avec un réseau faible + réception des notifications Firebase.
importScripts("config.js");

const CACHE = "ead-backstage-v23";
const FICHIERS = ["./", "index.html", "style.css", "config.js", "app.js", "donnees.js", "dispatch.js", "loges.js", "carte.js", "bureau.js", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png"];

const FB = self.APP_CONFIG && self.APP_CONFIG.FIREBASE;
if (FB && FB.apiKey) {
  importScripts("https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js",
    "https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js");
  firebase.initializeApp(FB);
  // Les messages avec un bloc « notification » sont affichés automatiquement par Firebase.
  firebase.messaging();
}

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHIERS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(cles => Promise.all(cles.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Réseau d'abord (mises à jour visibles tout de suite), cache si pas de réseau. Les appels à Apps Script ne sont jamais mis en cache.
// « no-cache » : GitHub Pages laisse le navigateur garder ses fichiers 10 min, on redemande toujours s'ils ont changé.
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) return;
  e.respondWith(fetch(e.request, { cache: "no-cache" })
    .then(rep => {
      const copie = rep.clone();
      caches.open(CACHE).then(c => c.put(e.request, copie));
      return rep;
    })
    .catch(() => caches.match(e.request).then(r => r || caches.match("index.html"))));
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(fenetres => {
    const ouverte = fenetres.find(f => f.url.startsWith(self.registration.scope));
    return ouverte ? ouverte.focus() : self.clients.openWindow(self.registration.scope);
  }));
});
