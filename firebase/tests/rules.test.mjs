// Tests des règles Firestore, rôle par rôle, sur l'émulateur.
// Lancer : npm test (dans backstage/firebase). La matrice ci-dessous doit rester celle de firestore.rules
// et de appscript/Api_Roles.gs.
import { describe, it, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, getDocs, setDoc, updateDoc, addDoc, collection, query, where } from "firebase/firestore";

const ici = dirname(fileURLToPath(import.meta.url));
const REGLES = readFileSync(join(ici, "..", "firestore.rules"), "utf8");

const ROLES = ["president", "creation-rider", "admin", "dispatch-run", "loges", "cuisine", "runner", "media"];
const HORS_MEDIA = ROLES.filter(r => r !== "media");

// Qui lit quoi (les autres rôles sont refusés).
const LECTURE = {
  artistes: ["president", "creation-rider", "admin", "dispatch-run", "loges", "cuisine"],
  contacts: ["president", "creation-rider", "admin", "dispatch-run", "loges", "runner"],
  riders: ["loges", "creation-rider", "president", "admin", "cuisine"],
  runs: ["dispatch-run", "creation-rider", "president", "admin", "loges", "cuisine"],
  inventaire: ["creation-rider", "admin", "loges", "president", "cuisine"],
  runners: ["dispatch-run", "admin", "creation-rider", "runner"],
  todos: ["creation-rider", "admin"],
  photos: ["loges", "creation-rider", "admin", "president", "dispatch-run"],
  lieux: HORS_MEDIA,
  reglages: HORS_MEDIA,
  journal: ["admin"]
};

// Qui écrit quoi (création ou modification complète).
const ECRITURE = {
  artistes: ["president", "creation-rider", "admin"],
  contacts: ["president", "creation-rider", "admin"],
  riders: ["loges", "creation-rider", "president", "admin"],
  runs: ["dispatch-run", "creation-rider", "admin"],
  inventaire: ["creation-rider", "admin"],
  runners: ["admin"],
  todos: ["creation-rider", "admin"],
  photos: ["loges", "creation-rider", "admin"],
  lieux: ["admin"],
  reglages: ["admin"]
};

const SEED = {
  "artistes/a1": { nom: "Artiste 1", statutLoge: "", produits: [] },
  "contacts/a1": { telephone: "+33600000000" },
  "riders/a1": { produits: [{ nom: "Eau", prepare: false }] },
  "runs/r1": { runner: "Runner 1", statut: "A faire" },
  "runs/r2": { runner: "Runner 2", statut: "A faire" },
  "inventaire/i1": { nom: "Eau" },
  "runners/x1": { nom: "Runner 1" },
  "todos/t1": { texte: "Test" },
  "photos/p1": { data: "x" },
  "lieux/l1": { nom: "Festival" },
  "reglages/g1": { secours: false },
  "journal/j1": { texte: "entrée" }
};

let env;

function chemin(nom) {
  return nom.split("/");
}

async function seed() {
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    for (const [p, data] of Object.entries(SEED)) {
      await setDoc(doc(db, ...chemin(p)), data);
    }
  });
}

// Jeton comme délivré par Api_Jeton.gs : rôles et nom de runner en claims.
function connecte(roles, runner) {
  return env.authenticatedContext("uid-test", { roles, runner: runner || "" }).firestore();
}

before(async () => {
  env = await initializeTestEnvironment({
    projectId: "ead-backstage-test",
    firestore: { rules: REGLES }
  });
});

after(async () => {
  await env.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
  await seed();
});

describe("Refus par défaut", () => {
  it("sans connexion, rien n'est lisible", async () => {
    const db = env.unauthenticatedContext().firestore();
    for (const chemin_ of Object.keys(SEED)) {
      await assertFails(getDoc(doc(db, ...chemin(chemin_))));
    }
  });

  it("une collection inconnue est refusée, même pour admin", async () => {
    const db = connecte(["admin"]);
    await assertFails(getDoc(doc(db, "secret", "x")));
    await assertFails(setDoc(doc(db, "secret", "x"), { a: 1 }));
  });

  it("les FDR des artistes ne sont accessibles à aucun client, même admin", async () => {
    const db = connecte(["admin"]);
    await assertFails(getDoc(doc(db, "fdr", "a1")));
    await assertFails(setDoc(doc(db, "fdr", "a1"), { a: 1 }));
    await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "fdr", "a1")));
  });

  it("un jeton sans rôle est refusé partout", async () => {
    const db = connecte([]);
    await assertFails(getDoc(doc(db, "artistes", "a1")));
    await assertFails(getDoc(doc(db, "lieux", "l1")));
  });
});

describe("Lecture par rôle", () => {
  for (const [collection_, autorises] of Object.entries(LECTURE)) {
    for (const role of ROLES) {
      // Le runner lit ses propres runs seulement : r1 appartient à « Runner 1 ».
      const attendu = autorises.includes(role) || (role === "runner" && collection_ === "runs");
      const id = Object.keys(SEED).find(k => k.startsWith(collection_ + "/")).split("/")[1];
      it(`${role} ${attendu ? "lit" : "ne lit pas"} ${collection_}`, async () => {
        const db = connecte([role], "Runner 1");
        const ref = doc(db, collection_, id);
        if (attendu) await assertSucceeds(getDoc(ref));
        else await assertFails(getDoc(ref));
      });
    }
  }
});

describe("Écriture par rôle", () => {
  for (const [collection_, autorises] of Object.entries(ECRITURE)) {
    for (const role of ROLES) {
      const attendu = autorises.includes(role);
      it(`${role} ${attendu ? "écrit" : "n'écrit pas"} dans ${collection_}`, async () => {
        const db = connecte([role], "Runner 1");
        const ref = doc(db, collection_, "nouveau");
        const donnees = collection_ === "runs" ? { runner: "Runner 1", statut: "A faire" } : { nom: "Test" };
        if (attendu) await assertSucceeds(setDoc(ref, donnees));
        else await assertFails(setDoc(ref, donnees));
      });
    }
  }
});

describe("Cas particuliers", () => {
  it("runner : change le statut de son run", async () => {
    const db = connecte(["runner"], "Runner 1");
    await assertSucceeds(updateDoc(doc(db, "runs", "r1"), { statut: "En Route", statutMajLe: "2027-07-22T10:00" }));
  });

  it("runner : marque son run pour la synchro vers la fiche", async () => {
    const db = connecte(["runner"], "Runner 1");
    await assertSucceeds(updateDoc(doc(db, "runs", "r1"), { statut: "Terminé", aSynchroniserSheet: true }));
  });

  it("runner : statut automatique et statut d'avant (bouton Annuler)", async () => {
    const db = connecte(["runner"], "Runner 1");
    await assertSucceeds(updateDoc(doc(db, "runs", "r1"), { statut: "Artiste OK", statutAuto: true, statutAvant: "En Route", aSynchroniserSheet: true }));
    await assertFails(updateDoc(doc(db, "runs", "r1"), { statut: "Terminé", statutAuto: true, pax: 9 }));
  });

  it("runner : ne touche ni à l'heure ni au runner", async () => {
    const db = connecte(["runner"], "Runner 1");
    await assertFails(updateDoc(doc(db, "runs", "r1"), { statut: "En Route", heure: "12:00" }));
    await assertFails(updateDoc(doc(db, "runs", "r1"), { runner: "Runner 2" }));
  });

  it("runner : ne lit pas le run d'un autre runner", async () => {
    const db = connecte(["runner"], "Runner 1");
    await assertFails(getDoc(doc(db, "runs", "r2")));
  });

  it("runner : la requête de l'écran runner (ses runs, filtrés) est acceptée", async () => {
    const db = connecte(["runner"], "Runner 1");
    await assertSucceeds(getDocs(query(collection(db, "runs"), where("runner", "==", "Runner 1"))));
  });

  it("runner : une liste de tous les runs (sans filtre) est refusée", async () => {
    const db = connecte(["runner"], "Runner 1");
    await assertFails(getDocs(collection(db, "runs")));
  });

  it("runner sans nom de runner : ne lit aucun run", async () => {
    const db = connecte(["runner"], "");
    await assertFails(getDoc(doc(db, "runs", "r1")));
  });

  it("téléphones : un runner lit les contacts de tous les artistes (décision validée)", async () => {
    const db = connecte(["runner"], "Runner 2");
    await assertSucceeds(getDoc(doc(db, "contacts", "a1")));
    await assertSucceeds(getDocs(collection(db, "contacts")));
  });

  it("loges : ne modifie que le statut de la loge d'une fiche artiste", async () => {
    const db = connecte(["loges"]);
    await assertSucceeds(updateDoc(doc(db, "artistes", "a1"), { statutLoge: "Prête", statutLogeLe: "2027-07-23T10:00" }));
    await assertFails(updateDoc(doc(db, "artistes", "a1"), { nom: "Nouveau nom" }));
  });

  it("cuisine : ne modifie que les produits d'un rider (case « préparé »)", async () => {
    const db = connecte(["cuisine"]);
    await assertSucceeds(updateDoc(doc(db, "riders", "a1"), { produits: [{ nom: "Eau", prepare: true }] }));
    await assertFails(updateDoc(doc(db, "riders", "a1"), { produits: [], commentaire: "x" }));
  });

  it("media : ne lit aucune collection Firestore (il passe par l'action « arrivees » de l'API)", async () => {
    const db = connecte(["media"]);
    for (const chemin_ of Object.keys(SEED)) {
      await assertFails(getDoc(doc(db, ...chemin(chemin_))));
    }
  });

  it("media cumulé avec un autre rôle : les droits de l'autre rôle s'appliquent", async () => {
    const db = connecte(["media", "loges"]);
    await assertSucceeds(getDoc(doc(db, "artistes", "a1")));
    await assertSucceeds(getDoc(doc(db, "lieux", "l1")));
  });

  it("journal : aucun client n'y écrit (même admin), lecture admin seulement", async () => {
    for (const role of ROLES) {
      const db = connecte([role]);
      await assertFails(addDoc(collection(db, "journal"), { texte: "connexion" }));
      await assertFails(setDoc(doc(db, "journal", "j1"), { texte: "modifié" }));
      await assertFails(updateDoc(doc(db, "journal", "j1"), { texte: "modifié" }));
    }
  });

  it("runner : statut inconnu, « Run annulé » ou statut libre refusés", async () => {
    const db = connecte(["runner"], "Runner 1");
    await assertFails(updateDoc(doc(db, "runs", "r1"), { statut: "Fait" }));
    await assertFails(updateDoc(doc(db, "runs", "r1"), { statut: "Run annulé" }));
    await assertFails(updateDoc(doc(db, "runs", "r1"), { statut: "<img src=x onerror=alert(1)>" }));
    await assertFails(updateDoc(doc(db, "runs", "r1"), { statut: 3 }));
  });

  it("runner : ne peut pas signer un statut au nom d'un autre runner", async () => {
    const db = connecte(["runner"], "Runner 1");
    await assertFails(updateDoc(doc(db, "runs", "r1"), { statut: "En Route", statutMajPar: "Runner 2" }));
    await assertSucceeds(updateDoc(doc(db, "runs", "r1"), { statut: "En Route", statutMajPar: "Runner 1" }));
  });

  it("runner : types des indicateurs contrôlés", async () => {
    const db = connecte(["runner"], "Runner 1");
    await assertFails(updateDoc(doc(db, "runs", "r1"), { statut: "En Route", aSynchroniserSheet: "oui" }));
    await assertFails(updateDoc(doc(db, "runs", "r1"), { statut: "En Route", statutAuto: "x" }));
    await assertFails(updateDoc(doc(db, "runs", "r1"), { statut: "En Route", statutAvant: "n'importe quoi" }));
    await assertFails(updateDoc(doc(db, "runs", "r1"), { statut: "En Route", statutMajLe: "x".repeat(41) }));
  });

  it("runner : ne rouvre pas un run annulé par le dispatch", async () => {
    await env.withSecurityRulesDisabled(async ctx => {
      await setDoc(doc(ctx.firestore(), "runs", "r3"), { runner: "Runner 1", statut: "Run annulé" });
    });
    const db = connecte(["runner"], "Runner 1");
    await assertFails(updateDoc(doc(db, "runs", "r3"), { statut: "En Route" }));
  });

  it("cuisine : ne peut ni ajouter ni retirer un produit d'un rider", async () => {
    const db = connecte(["cuisine"]);
    await assertFails(updateDoc(doc(db, "riders", "a1"), { produits: [{ nom: "Eau", prepare: true }, { nom: "Vin", prepare: true }] }));
  });

  it("plusieurs rôles : les droits s'additionnent", async () => {
    const db = connecte(["cuisine", "loges"]);
    await assertSucceeds(getDoc(doc(db, "riders", "a1")));
    await assertSucceeds(updateDoc(doc(db, "artistes", "a1"), { statutLoge: "Prête" }));
    await assertFails(setDoc(doc(db, "lieux", "l2"), { nom: "Nouveau" }));
  });
});
