// Configuration de l'appli. Tout ici est public (le dépôt GitHub Pages est public) : aucun mot de passe ni clé privée.
self.APP_CONFIG = {
  // URL du déploiement Apps Script « Application Web » (exécuter en tant que Moi, accès Tout le monde)
  API_URL: "https://script.google.com/macros/s/AKfycbx5ig3qQzwPtw7ryKB0H-DxiHWR0QTR3nfyvYiVPjmk1b4TouiT4ucNA8wALrRYjday/exec",

  FESTIVAL: "EAD 2027",
  POLL_SECONDES: 15,

  // Console Firebase > Paramètres du projet > Général > Vos applications > Application Web > Configuration du SDK
  FIREBASE: null,
  // FIREBASE: { apiKey: "...", authDomain: "...", projectId: "...", messagingSenderId: "...", appId: "..." },

  // Console Firebase > Paramètres du projet > Cloud Messaging > Certificats Web Push > Paire de clés (clé publique)
  VAPID_KEY: ""
};
