/* EAD Backstage : accès aux données Firestore (lot 1).
 * - Lecture en direct : écoute des requêtes (onSnapshot), mise à jour sans rechargement complet.
 * - Cache hors ligne : persistance IndexedDB, l'app s'ouvre et se lit sans réseau.
 * - Écritures en file : Firestore garde les écritures sur le téléphone et les envoie au retour du réseau.
 * Chargé avant app.js. L'interface n'utilise pas encore ces fonctions (migration dans les lots suivants).
 */
const Donnees = (() => {
  let base = null;
  let persistance = "en cours"; // "en cours" | "active" | "indisponible"
  let enVol = 0; // écritures lancées pendant cette session et pas encore confirmées par le serveur
  let surChangement = null;
  let surPanne = null; // appelé avec chaque erreur Firestore (écoute ou écriture) : l'app y détecte un quota atteint ou une panne

  // Compteur de lectures facturées de ce téléphone, par jour (localStorage). Les documents venant du cache local ne comptent pas.
  // Sert à mesurer la consommation du quota gratuit (50 000 lectures par jour pour tout le projet).
  function cleLectures() {
    const d = new Date();
    return "ead_lectures_" + d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function compter(n) {
    if (!n) return;
    try {
      localStorage.setItem(cleLectures(), String((Number(localStorage.getItem(cleLectures())) || 0) + n));
    } catch (e) { /* stockage plein : pas de compteur */ }
  }

  function lectures() {
    return Number(localStorage.getItem(cleLectures())) || 0;
  }

  function signalerErreur(err) {
    if (surPanne) surPanne(err);
  }

  function surErreur(cb) {
    surPanne = cb;
  }

  function signaler() {
    if (surChangement) surChangement(etat());
  }

  // Ouvre la base une seule fois. À appeler après firebase.initializeApp et une connexion réussie.
  function ouvrir() {
    if (base) return base;
    base = firebase.firestore();
    base.enablePersistence({ synchronizeTabs: true })
      .catch(() => base.enablePersistence()) // navigateur sans synchronisation entre onglets
      .then(() => {
        persistance = "active";
        signaler();
      })
      .catch(err => {
        // Sans persistance, la base marche quand même : seul le cache hors ligne manque.
        persistance = "indisponible";
        console.warn("Cache hors ligne indisponible : " + (err && err.code));
        signaler();
      });
    return base;
  }

  function collection(nom) {
    return ouvrir().collection(nom);
  }

  // Écoute une requête en direct. cb reçoit { documents, enAttente, depuisCache }.
  // Renvoie la fonction qui arrête l'écoute.
  function ecouter(requete, cb, surErreurEcoute) {
    return requete.onSnapshot({ includeMetadataChanges: true }, snap => (!snap.metadata.fromCache && compter(snap.docChanges().length), cb({
      documents: snap.docs.map(d => Object.assign({ id: d.id }, d.data())),
      enAttente: snap.metadata.hasPendingWrites,
      depuisCache: snap.metadata.fromCache
    })), err => {
      signalerErreur(err);
      if (surErreurEcoute) surErreurEcoute(err);
    });
  }

  // La promesse se résout quand le serveur confirme. Hors ligne, l'écriture reste sur le téléphone et part au retour du réseau.
  // Si les règles la refusent, la promesse est rejetée.
  function suivre(promesse) {
    enVol++;
    signaler();
    return promesse.then(
      r => { enVol--; signaler(); return r; },
      e => { enVol--; signaler(); signalerErreur(e); throw e; }
    );
  }

  function ecrire(chemin, valeurs) {
    return suivre(ouvrir().doc(chemin).set(valeurs, { merge: true }));
  }

  function mettreAJour(chemin, champs) {
    return suivre(ouvrir().doc(chemin).update(champs));
  }

  function supprimer(chemin) {
    return suivre(ouvrir().doc(chemin).delete());
  }

  function ajouter(nomCollection, valeurs) {
    return suivre(ouvrir().collection(nomCollection).add(valeurs));
  }

  function etat() {
    return { persistance, enAttente: enVol, enLigne: navigator.onLine };
  }

  function surEtat(cb) {
    surChangement = cb;
  }

  // À la déconnexion : retire les données locales (un autre compte peut se connecter ensuite sur ce téléphone).
  // Refusé s'il reste des écritures de cette session non envoyées, pour ne pas les perdre.
  // Vrai s'il reste des écritures non envoyées au serveur (y compris d'une session précédente).
  // Sans réseau, une écriture en attente ne se confirme pas : au bout de 3 s, on considère qu'elle attend encore.
  function ecritureEnAttente() {
    const attente = ouvrir().waitForPendingWrites().then(() => false);
    const delai = new Promise(resolve => setTimeout(() => resolve(true), 3000));
    return Promise.race([attente, delai]);
  }

  async function effacerLocal() {
    if (!base) return true;
    if (enVol > 0) return false;
    if (await ecritureEnAttente()) return false;
    const ancienne = base;
    base = null;
    persistance = "en cours";
    await ancienne.terminate();
    await ancienne.clearPersistence().catch(() => {});
    return true;
  }

  window.addEventListener("online", signaler);
  window.addEventListener("offline", signaler);

  return { ouvrir, collection, ecouter, ecrire, mettreAJour, ajouter, supprimer, etat, surEtat, surErreur, compter, lectures, effacerLocal, ecritureEnAttente };
})();
