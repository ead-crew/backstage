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

// Qui lit quoi (les autres rôles sont refusés).
const LECTURE = {
  artistes: ["president", "creation-rider", "admin", "dispatch-run", "loges", "cuisine", "media"],
  contacts: ["president", "creation-rider", "admin", "dispatch-run", "loges"],
  riders: ["loges", "creation-rider", "president", "admin", "cuisine"],
  runs: ["dispatch-run", "creation-rider", "president", "admin", "loges", "cuisine"],
  inventaire: ["creation-rider", "admin", "loges", "president", "cuisine"],
  runners: ["dispatch-run", "admin", "creation-rider", "runner"],
  todos: ["creation-rider", "admin"],
  photos: ["loges", "creation-rider", "admin", "president", "dispatch-run"],
  lieux: ROLES,
  reglages: ROLES,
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
  "runs/r1/contact/artistes": { liste: [{ nom: "Artiste 1", tel: "+33600000000" }] },
  "runs/r2/contact/artistes": { liste: [{ nom: "Artiste 2", tel: "+33611111111" }] },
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

  it("téléphones d'un run : le runner de ce run les lit", async () => {
    const db = connecte(["runner"], "Runner 1");
    await assertSucceeds(getDoc(doc(db, "runs", "r1", "contact", "artistes")));
  });

  it("téléphones d'un run : l'écoute de toute la sous-collection (ce que fait l'app) est acceptée pour le runner du run", async () => {
    const db = connecte(["runner"], "Runner 1");
    await assertSucceeds(getDocs(collection(db, "runs", "r1", "contact")));
  });

  it("téléphones d'un run : l'écoute de la sous-collection d'un autre run est refusée", async () => {
    const db = connecte(["runner"], "Runner 1");
    await assertFails(getDocs(collection(db, "runs", "r2", "contact")));
  });

  it("téléphones d'un run : un autre runner ne les lit pas", async () => {
    const db = connecte(["runner"], "Runner 1");
    await assertFails(getDoc(doc(db, "runs", "r2", "contact", "artistes")));
  });

  it("téléphones d'un run : un runner sans nom de runner ne les lit pas", async () => {
    const db = connecte(["runner"], "");
    await assertFails(getDoc(doc(db, "runs", "r1", "contact", "artistes")));
  });

  it("téléphones d'un run : dispatch, loges et admin les lisent ; cuisine et média non", async () => {
    await assertSucceeds(getDoc(doc(connecte(["dispatch-run"]), "runs", "r1", "contact", "artistes")));
    await assertSucceeds(getDoc(doc(connecte(["loges"]), "runs", "r1", "contact", "artistes")));
    await assertSucceeds(getDoc(doc(connecte(["admin"]), "runs", "r1", "contact", "artistes")));
    await assertFails(getDoc(doc(connecte(["cuisine"]), "runs", "r1", "contact", "artistes")));
    await assertFails(getDoc(doc(connecte(["media"]), "runs", "r1", "contact", "artistes")));
  });

  it("téléphones d'un run : seul le dispatch (ou admin) les écrit, pas le runner", async () => {
    await assertSucceeds(setDoc(doc(connecte(["dispatch-run"]), "runs", "r1", "contact", "artistes"), { liste: [] }));
    await assertFails(setDoc(doc(connecte(["runner"], "Runner 1"), "runs", "r1", "contact", "artistes"), { liste: [] }));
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

  it("media : lit les artistes mais jamais les contacts", async () => {
    const db = connecte(["media"]);
    await assertSucceeds(getDoc(doc(db, "artistes", "a1")));
    await assertFails(getDoc(doc(db, "contacts", "a1")));
  });

  it("journal : ajout possible pour tout rôle, lecture admin seulement", async () => {
    const db = connecte(["media"]);
    await assertSucceeds(addDoc(collection(db, "journal"), { texte: "connexion" }));
    await assertFails(updateDoc(doc(db, "journal", "j1"), { texte: "modifié" }));
  });

  it("plusieurs rôles : les droits s'additionnent", async () => {
    const db = connecte(["cuisine", "loges"]);
    await assertSucceeds(getDoc(doc(db, "riders", "a1")));
    await assertSucceeds(updateDoc(doc(db, "artistes", "a1"), { statutLoge: "Prête" }));
    await assertFails(setDoc(doc(db, "lieux", "l2"), { nom: "Nouveau" }));
  });
});
