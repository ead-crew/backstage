// Configuration de l'appli. Tout ici est public (le dépôt GitHub Pages est public) : aucun mot de passe ni clé privée.
self.APP_CONFIG = {
  // URL du déploiement Apps Script « Application Web » (exécuter en tant que Moi, accès Tout le monde)
  API_URL: "https://script.google.com/macros/s/AKfycbx5ig3qQzwPtw7ryKB0H-DxiHWR0QTR3nfyvYiVPjmk1b4TouiT4ucNA8wALrRYjday/exec",

  FESTIVAL: "EAD 2027",
  POLL_SECONDES: 15,

  // Console Firebase > Paramètres du projet > Général > Vos applications > Application Web > Configuration du SDK
  FIREBASE: {
    apiKey: "AIzaSyDaaspltJ9VxBgBDYj2aVRRplDIA6RK_LQ",
    authDomain: "ead-backstage.firebaseapp.com",
    projectId: "ead-backstage",
    storageBucket: "ead-backstage.firebasestorage.app",
    messagingSenderId: "703204823687",
    appId: "1:703204823687:web:ea33b87610a8b9ffa15e22"
  },

  // Console Firebase > Paramètres du projet > Cloud Messaging > Certificats Web Push > Paire de clés (clé publique)
  VAPID_KEY: "BJhoXAE8WelughvlQpIMsv6AkF5jggcQeamLhsacNg0F0IitVCcdgmlyhRqM_NwjY8xawJXlhtLN-PLhGu3o6Cw"
};
