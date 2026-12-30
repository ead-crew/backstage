/**
 * APPLI MOBILE - ROLES
 * Source unique des 8 rôles et des droits par action. Les accès serveur (Api_Serveur.gs),
 * les notifications (Api_Notifs.gs), la carte (Geo_Serveur.gs) et les jetons Firebase (Api_Jeton.gs)
 * passent par ici. Les règles Firestore (firestore.rules) reprennent la même matrice.
 *
 * Compatibilité : la colonne Rôles de « _Comptes App » contient encore « dispatch » sur les comptes existants ;
 * ce nom est lu comme « dispatch-run ». Ne pas le supprimer avant d'avoir réécrit la colonne.
 */

const API_ROLES = ["president", "creation-rider", "admin", "dispatch-run", "loges", "cuisine", "runner", "media"];
const API_ROLES_ALIAS = { dispatch: "dispatch-run" };

// Rôles qui donnent accès à des données sensibles (téléphones, e-mails, allergies, écriture des runs) :
// leur code personnel est plus long (Api_Comptes.gs) et leur lien de connexion expire plus vite.
const API_ROLES_SENSIBLES = ["admin", "president", "dispatch-run"];

// Droits par capacité : une capacité est accordée si l'utilisateur a au moins un des rôles listés.
const API_CAPACITES = {
  statut: ["dispatch-run", "admin"],
  runsEdition: ["dispatch-run", "creation-rider", "admin"],
  ridersEdition: ["loges", "dispatch-run", "creation-rider", "president", "admin"],
  // Case « préparé » : la cuisine la partage avec les loges (elle ne modifie rien d'autre dans le rider).
  cocher: ["loges", "dispatch-run", "creation-rider", "president", "admin", "cuisine"],
  exports: ["loges", "dispatch-run", "creation-rider", "president", "cuisine", "admin"],
  artistesEdition: ["president", "creation-rider", "admin"],
  inventaire: ["creation-rider", "admin"],
  comptes: ["admin"],
  // FDR en ligne des artistes : accès, suivi, saisie à leur place, effacement.
  fdrGestion: ["president", "creation-rider", "admin"],
  vueDispatch: ["dispatch-run", "admin"],
  vueLoges: ["loges", "cuisine", "president", "creation-rider", "admin"],
  // Artistes arrivés, sans contact ni téléphone (Api_Terrain.gs)
  arrivees: ["media", "admin"],
  // Téléphones et infos de contact des artistes : même liste que la collection Firestore « contacts » (firestore.rules).
  // La cuisine et le média ne les voient pas, ni dans « donnees » ni dans les exports.
  contacts: ["president", "creation-rider", "admin", "dispatch-run", "loges", "runner"],
  // FDR et texte des runs : contiennent les contacts (artiste, runners, responsable). Les exports repas et riders restent ouverts à la cuisine.
  fdr: ["loges", "dispatch-run", "creation-rider", "president", "admin"],
  // Timeline et carte : tout compte connecté sauf le média (il ne voit que les arrivées).
  timeline: ["president", "creation-rider", "admin", "dispatch-run", "loges", "cuisine", "runner"],
  // Carte (positions des runners en direct) : dispatch, admin, loges (arrivées) et runners. Ni cuisine, ni président, ni création rider, ni média.
  carte: ["admin", "dispatch-run", "loges", "runner"]
};

// Liste de rôles saisie (« runner, loges ») -> rôles connus, sans doublon, alias appliqué.
function apiRolesDe_(texte) {
  const trouves = String(texte || "").toLowerCase().split(/[,;\s]+/)
    .map(r => API_ROLES_ALIAS[r] || r)
    .filter(r => API_ROLES.indexOf(r) !== -1);
  return trouves.filter((r, i) => trouves.indexOf(r) === i);
}

function apiPeut_(user, capacite) {
  const autorises = API_CAPACITES[capacite] || [];
  return user.roles.some(r => autorises.indexOf(r) !== -1);
}
