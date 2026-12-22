/**
 * APPLI MOBILE - JETON FIREBASE
 * Après la connexion par code personnel, le serveur délivre un jeton Firebase (« custom token ») qui porte
 * les rôles du compte. Les règles Firestore (firestore.rules) lisent ces rôles pour décider de ce qui est accessible.
 *
 * Secret : la clé du compte de service Firebase est dans la propriété de script FIREBASE_SA_JSON
 * (Paramètres du projet > Propriétés du script), jamais dans ce fichier. Sans cette propriété,
 * le serveur ne délivre pas de jeton et l'app reste sur l'API actuelle.
 */

const API_JETON_CFG = {
  PROPRIETE_SA: "FIREBASE_SA_JSON",
  AUD: "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit",
  DUREE_SECONDES: 3600 // maximum accepté par Firebase pour un jeton personnalisé
};

function apiJetonFirebase_(user) {
  const brut = PropertiesService.getScriptProperties().getProperty(API_JETON_CFG.PROPRIETE_SA);
  if (!brut) return null;
  try {
    const sa = JSON.parse(brut);
    const maintenant = Math.floor(Date.now() / 1000);
    const entete = apiBase64Url_(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const charge = apiBase64Url_(JSON.stringify({
      iss: sa.client_email,
      sub: sa.client_email,
      aud: API_JETON_CFG.AUD,
      iat: maintenant,
      exp: maintenant + API_JETON_CFG.DUREE_SECONDES,
      uid: apiUidFirebase_(user.nom),
      claims: { roles: user.roles, runner: user.runner || "" }
    }));
    const entree = entete + "." + charge;
    const signature = Utilities.computeRsaSha256Signature(entree, sa.private_key);
    return entree + "." + apiBase64Url_(signature, true);
  } catch (err) {
    // Le détail reste dans les journaux Apps Script ; l'app garde son fonctionnement sans jeton.
    console.error("Jeton Firebase non délivré : " + err.message);
    return null;
  }
}

// Identifiant Firebase stable et non lisible par le nom : même compte = même uid, sans exposer le nom.
function apiUidFirebase_(nom) {
  return "ead_" + apiHash_("uid:" + apiNormaliser_(nom)).slice(0, 40);
}

function apiBase64Url_(valeur, estOctets) {
  const octets = estOctets ? valeur : Utilities.newBlob(valeur, "text/plain").getBytes();
  return Utilities.base64EncodeWebSafe(octets).replace(/=+$/, "");
}
