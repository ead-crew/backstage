/**
 * NETTOYAGE FIRESTORE : anciennes sous-collections « runs/{id}/contact », créées par un import antérieur et devenues
 * orphelines (les téléphones sont dans la collection « contacts »). À lancer depuis l'éditeur Apps Script.
 * Réutilise le compte de service de Sync_Serveur.gs. Lance d'abord l'aperçu : il ne supprime rien.
 */

// Liste les documents de toutes les sous-collections nommées « contact » (une seule requête). Renvoie les chemins relatifs.
function nettoyageListerContactsOrphelins_() {
  const r = syncHttp_(syncBaseUrl_() + ":runQuery", "post", {
    structuredQuery: { from: [{ collectionId: "contact", allDescendants: true }], limit: 1000 }
  });
  if (r.code !== 200) throw new Error("Lecture des sous-collections « contact » : code " + r.code + " " + r.texte.slice(0, 200));
  return JSON.parse(r.texte)
    .filter(x => x.document)
    .map(x => x.document.name.split("/documents/")[1])
    .filter(chemin => chemin.indexOf("runs/") === 0 && chemin.split("/").length === 4);
}

// Aperçu : affiche ce qui serait supprimé, sans rien supprimer.
function nettoyageContactsOrphelinsApercu() {
  const chemins = nettoyageListerContactsOrphelins_();
  console.log(chemins.length + " document(s) dans des sous-collections runs/{id}/contact.");
  chemins.slice(0, 20).forEach(c => console.log("  " + c));
  return chemins;
}

// Suppression définitive des documents listés par l'aperçu (seulement runs/{id}/contact/{doc}).
function nettoyageContactsOrphelinsSupprimer() {
  const chemins = nettoyageListerContactsOrphelins_();
  for (let i = 0; i < chemins.length; i += 400) {
    syncEcrireLot_(chemins.slice(i, i + 400).map(c => ({ chemin: c, supprimer: true })));
  }
  console.log(chemins.length + " document(s) supprimé(s).");
  return chemins.length;
}
