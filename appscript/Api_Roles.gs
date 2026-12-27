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
  vueDispatch: ["dispatch-run", "admin"],
  vueLoges: ["loges", "cuisine", "president", "creation-rider", "admin"],
  // Artistes arrivés, sans contact ni téléphone (Api_Terrain.gs)
  arrivees: ["media", "admin"]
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
