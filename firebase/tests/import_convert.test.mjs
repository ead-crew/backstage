// Tests des fonctions de conversion de l'import Firestore (appscript/Import_Firestore.gs), sans Google Apps Script.
// Le fichier .gs est chargé tel quel dans un contexte isolé ; seules les fonctions pures sont appelées.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const ici = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(ici, "..", "..", "appscript", "Import_Firestore.gs"), "utf8");
// Date est passée au contexte pour que « instanceof Date » reconnaisse les dates du test.
const brut = vm.runInNewContext(
  source + "\n;({ fsValeur_, fsChamps_, importIdDoc_, importArtisteDoc_, importContactDoc_, importContactsRunDoc_ })",
  { Date }
);
// Les objets créés dans le contexte isolé ont un autre prototype : on les recopie pour les comparer proprement.
const copie = x => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));
const f = Object.fromEntries(Object.entries(brut).map(([nom, fn]) => [nom, (...a) => copie(fn(...a))]));

describe("Valeurs Firestore", () => {
  it("texte", () => assert.deepEqual(f.fsValeur_("abc"), { stringValue: "abc" }));
  it("entier", () => assert.deepEqual(f.fsValeur_(3), { integerValue: "3" }));
  it("décimal", () => assert.deepEqual(f.fsValeur_(2.5), { doubleValue: 2.5 }));
  it("booléen", () => assert.deepEqual(f.fsValeur_(false), { booleanValue: false }));
  it("vide", () => assert.deepEqual(f.fsValeur_(null), { nullValue: null }));
  it("date en ISO UTC", () => {
    const d = new Date("2027-07-23T12:30:00Z");
    assert.deepEqual(f.fsValeur_(d), { timestampValue: "2027-07-23T12:30:00.000Z" });
  });
  it("liste", () => assert.deepEqual(f.fsValeur_([1, "a"]), { arrayValue: { values: [{ integerValue: "1" }, { stringValue: "a" }] } }));
  it("objet imbriqué", () => assert.deepEqual(
    f.fsValeur_({ a: { b: true } }),
    { mapValue: { fields: { a: { mapValue: { fields: { b: { booleanValue: true } } } } } } }
  ));
  it("une date n'est pas prise pour un objet ordinaire", () => {
    assert.ok("timestampValue" in f.fsValeur_(new Date()));
  });
  it("champ undefined ignoré", () => assert.deepEqual(f.fsChamps_({ a: undefined, b: "x" }), { b: { stringValue: "x" } }));
});

describe("Identifiants de document", () => {
  it("espaces au bord retirés", () => assert.equal(f.importIdDoc_("  RUN-0001 "), "RUN-0001"));
  it("slash remplacé (sinon Firestore prendrait un chemin)", () => assert.equal(f.importIdDoc_("A/B"), "A-B"));
  it("vide reste vide", () => assert.equal(f.importIdDoc_(undefined), ""));
});

describe("Fiches artistes et contacts", () => {
  const artiste = { nom: "Artiste 1", sheet: "Fiche 1", tel: "0600000000", infosContact: "Manager", contact: "x", stage: "Scène A", loge: "L1" };

  it("la fiche n'a aucun champ de contact", () => {
    const d = f.importArtisteDoc_(artiste);
    assert.ok(!("tel" in d));
    assert.ok(!("infosContact" in d));
    assert.ok(!("contact" in d));
  });

  it("les champs absents deviennent une chaîne vide", () => {
    const d = f.importArtisteDoc_(artiste);
    assert.equal(d.hotel, "");
    assert.equal(d.stage, "Scène A");
  });

  it("les contacts sont dans leur propre document", () => {
    assert.deepEqual(f.importContactDoc_(artiste), { tel: "0600000000", infosContact: "Manager", contact: "x" });
  });
});

describe("Téléphones par run (runs/{id}/contact/artistes)", () => {
  // Fiches indexées par nom de feuille (sheet), comme dans importPreparer_.
  const fiches = {
    "Fiche 1": { idArtiste: "a1", sheet: "Fiche 1", nom: "Artiste 1", tel: "0600000000", infosContact: "Manager" },
    "Fiche 2": { idArtiste: "a2", sheet: "Fiche 2", nom: "Artiste 2", tel: "" }
  };
  // Membres d'un run tels que produits par l'analyse : id = identifiant de LIGNE (pas celui de l'artiste).
  const run = { key: "RUN-1", artistes: [
    { id: "a1-R001", nom: "Artiste 1", sheet: "Fiche 1" },
    { id: "a2-R001", nom: "Artiste 2", sheet: "Fiche 2" }
  ] };

  it("un seul document avec une liste nom + téléphone", () => {
    assert.deepEqual(f.importContactsRunDoc_(run, fiches), {
      liste: [{ nom: "Artiste 1", tel: "0600000000" }, { nom: "Artiste 2", tel: "" }]
    });
  });

  it("le téléphone est retrouvé par la feuille, même si l'identifiant de ligne n'est pas celui de l'artiste", () => {
    const d = f.importContactsRunDoc_({ artistes: [{ id: "QOM1-R001", nom: "Artiste 1", sheet: "Fiche 1" }] }, fiches);
    assert.deepEqual(d, { liste: [{ nom: "Artiste 1", tel: "0600000000" }] });
  });

  it("n'emporte ni email ni infos de contact", () => {
    const d = f.importContactsRunDoc_(run, fiches);
    assert.ok(!JSON.stringify(d).includes("Manager"));
  });

  it("fiche absente : téléphone vide, pas d'erreur", () => {
    assert.deepEqual(f.importContactsRunDoc_({ artistes: [{ id: "zz", nom: "Inconnu", sheet: "Inconnue" }] }, fiches), {
      liste: [{ nom: "Inconnu", tel: "" }]
    });
  });
});
