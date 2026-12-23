// Tests des règles de synchro Sheets <-> Firestore (appscript/Sync_Logique.gs), sans Google Apps Script.
// Le fichier .gs est chargé tel quel dans un contexte isolé ; seules les fonctions pures sont appelées.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const ici = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(ici, "..", "..", "appscript", "Sync_Logique.gs"), "utf8");
// Date est passée au contexte pour que « instanceof Date » reconnaisse les dates du test.
const f = vm.runInNewContext(
  source + "\n;({ syncMs_, syncTexte_, syncDecode_, syncDecodeChamps_, syncEnAttente_, syncArbitrer_, syncProduitNouveau_, syncFusionnerProduits_, syncNouvelIdProduit_, syncChampsRun_, syncDocRun_, syncCleProduits_, syncCleRun_, syncValeurFile_, syncFileDepuisProprietes_, syncQteEgale_, syncRunInchange_, syncRunsDisparus_, syncProduitsASupprimer_, SYNC_CFG })",
  { Date }
);
// Les objets créés dans le contexte isolé ont un autre prototype : on les recopie pour les comparer proprement.
const copie = x => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

const T1 = "2027-07-23T10:00:00.000Z"; // dernière écriture dans la fiche
const AVANT = "2027-07-23T09:00:00.000Z";
const APRES = "2027-07-23T11:00:00.000Z";

describe("Dates et textes", () => {
  it("date ISO -> millisecondes", () => assert.equal(f.syncMs_(T1), Date.parse(T1)));
  it("vide -> 0", () => assert.equal(f.syncMs_(null), 0));
  it("texte illisible -> 0", () => assert.equal(f.syncMs_("n'importe quoi"), 0));
  it("texte : espaces au bord ignorés", () => assert.equal(f.syncTexte_("  10:30 "), "10:30"));
  it("booléen -> texte", () => assert.equal(f.syncTexte_(false), "false"));
});

describe("Décodage des valeurs REST Firestore", () => {
  it("entier et texte", () => assert.deepEqual(copie(f.syncDecodeChamps_({ n: { integerValue: "3" }, s: { stringValue: "a" } })), { n: 3, s: "a" }));
  it("date -> Date", () => {
    const v = f.syncDecode_({ timestampValue: T1 });
    assert.equal(v.getTime(), Date.parse(T1));
  });
  it("liste et objet imbriqué", () => {
    const v = copie(f.syncDecode_({ arrayValue: { values: [{ mapValue: { fields: { b: { booleanValue: true } } } }] } }));
    assert.deepEqual(v, [{ b: true }]);
  });
  it("valeur absente -> null", () => assert.equal(f.syncDecode_({ nullValue: null }), null));
});

describe("Document en attente", () => {
  it("pas de document : rien à faire", () => assert.equal(f.syncEnAttente_(null, AVANT), false));
  it("marqueur posé par l'appli : en attente", () => assert.equal(f.syncEnAttente_({ aSynchroniserSheet: true }, T1), true));
  it("champ changé après la fiche : en attente", () => assert.equal(f.syncEnAttente_({ champsMaj: { pu: APRES } }, T1), true));
  it("champ changé avant la fiche : rien à faire", () => assert.equal(f.syncEnAttente_({ champsMaj: { pu: AVANT } }, T1), false));
});

describe("Arbitrage champ par champ", () => {
  const champs = ["pu", "lieuPu"];
  it("fiche modifiée, appli inchangée : la fiche part dans Firestore", () => {
    const r = copie(f.syncArbitrer_({ pu: "10:00", lieuPu: "Gare" }, { pu: "10:30", lieuPu: "Gare" }, champs, {}, T1));
    assert.deepEqual(r, { aEcrire: { pu: "10:30" }, conflits: [] });
  });
  it("appli et fiche ont changé le même champ : l'appli gagne, le champ est signalé", () => {
    const r = copie(f.syncArbitrer_({ pu: "10:00", lieuPu: "Gare" }, { pu: "10:30", lieuPu: "Gare" }, champs, { pu: APRES }, T1));
    assert.deepEqual(r, { aEcrire: {}, conflits: ["pu"] });
  });
  it("appli a changé un autre champ : la fiche peut écrire celui qu'elle a changé", () => {
    const r = copie(f.syncArbitrer_({ pu: "10:00", lieuPu: "Gare" }, { pu: "10:30", lieuPu: "Hôtel" }, champs, { lieuPu: APRES }, T1));
    assert.deepEqual(r, { aEcrire: { pu: "10:30" }, conflits: ["lieuPu"] });
  });
  it("valeur identique : rien à écrire", () => {
    const r = copie(f.syncArbitrer_({ pu: "10:00" }, { pu: "10:00" }, ["pu"], {}, T1));
    assert.deepEqual(r, { aEcrire: {}, conflits: [] });
  });
});

describe("Identifiant de produit", () => {
  it("premier produit d'un artiste", () => assert.equal(f.syncNouvelIdProduit_("A1", []), "A1-P001"));
  it("suite après le plus grand numéro, sans réutiliser", () =>
    assert.equal(f.syncNouvelIdProduit_("A1", ["A1-P001", "A1-P003", "B2-P009"]), "A1-P004"));
});

describe("Fusion des produits d'une fiche", () => {
  const eau = { id: "A1-P001", cat: "Eau", produit: "Eau 1L", qte: "2", com: "", fait: false };
  it("quantité modifiée dans la fiche : reportée", () => {
    const r = copie(f.syncFusionnerProduits_([eau], [{ ...eau, qte: "3" }], [], null));
    assert.equal(r.produits[0].qte, "3");
    assert.deepEqual(r.conflits, []);
    assert.deepEqual(r.supprimes, []);
  });
  it("produit retiré de la fiche : supprimé, sauf si l'appli l'a modifié depuis", () => {
    const r = copie(f.syncFusionnerProduits_([eau], [], [], T1));
    assert.deepEqual(r.supprimes, ["A1-P001"]);
    assert.equal(r.produits.length, 0);
  });
  it("produit retiré de la fiche mais marqué par l'appli : gardé et repoussé dans la fiche", () => {
    const r = copie(f.syncFusionnerProduits_([{ ...eau, aSynchroniserSheet: true }], [], [], T1));
    assert.deepEqual(r.supprimes, []);
    assert.deepEqual(r.aPousser, ["A1-P001"]);
    assert.equal(r.produits.length, 1);
  });
  it("conflit sur la quantité : l'appli gagne et le produit est repoussé", () => {
    const r = copie(f.syncFusionnerProduits_([{ ...eau, champsMaj: { qte: APRES } }], [{ ...eau, qte: "3" }], [], T1));
    assert.deepEqual(r.conflits, [{ id: "A1-P001", champs: ["qte"] }]);
    assert.deepEqual(r.aPousser, ["A1-P001"]);
    assert.equal(r.produits[0].qte, "2");
  });
  it("ligne invalide (ignorée) : le produit ne bouge pas", () => {
    const r = copie(f.syncFusionnerProduits_([eau], [], ["A1-P001"], null));
    assert.deepEqual(r.supprimes, []);
    assert.equal(r.produits[0].qte, "2");
  });
  it("nouvelle ligne avec identifiant : ajoutée", () => {
    const nouveau = { id: "A1-P002", cat: "Snack", produit: "Barre", qte: "5", com: "", fait: false };
    const r = copie(f.syncFusionnerProduits_([eau], [eau, nouveau], [], null));
    assert.equal(r.produits.length, 2);
    assert.equal(r.produits[1].produit, "Barre");
  });
});

describe("Run : champs et document", () => {
  it("champs éditables d'un run", () => {
    const c = copie(f.syncChampsRun_({ sens: "Départ", pu: "10:00", lieuPu: "Gare", do: "11:00", lieuDo: "Aéroport", pax: 2, runner: "Léa", commentaire: "" }, "2027-07-23"));
    assert.equal(c.pax, "2");
    assert.equal(c.jour, "2027-07-23");
    assert.equal(c.runner, "Léa");
  });
  it("document d'un run reconstruit depuis les fiches", () => {
    const d = copie(f.syncDocRun_({
      key: "R1", groupe: "", sens: "Départ", jour: "2027-07-23", pu: "10:00", do: "11:00",
      lieuPu: "Gare", lieuDo: "Aéroport", paxTexte: "2", statut: "TODO", runner: "", commentaire: "",
      artistes: [{ sheet: "Anna", nom: "Anna B" }], incoherent: false
    }, { Anna: "A1" }));
    assert.equal(d.id, "R1");
    assert.equal(d.zone, "dep");
    assert.equal(d.pax, "2");
    assert.deepEqual(d.artistes, [{ idArtiste: "A1", nom: "Anna B", sheet: "Anna" }]);
  });
  it("sens « Arrivée » : zone arrivée", () => {
    assert.equal(f.syncDocRun_({ key: "R2", sens: "Arrivée", artistes: [] }, {}).zone, "arr");
  });
});

describe("File d'attente des modifications", () => {
  it("clés : produits par fiche, runs par fiche et ligne", () => {
    assert.equal(f.syncCleProduits_("Anna"), "SYNCQ_P|Anna");
    assert.equal(f.syncCleRun_("Anna", 17), "SYNCQ_R|Anna|17");
  });
  it("valeur : horodatage seul, ou avec nombre d'échecs", () => {
    assert.deepEqual(copie(f.syncValeurFile_("123")), { horodatage: "123", echecs: 0 });
    assert.deepEqual(copie(f.syncValeurFile_("123|3")), { horodatage: "123", echecs: 3 });
    assert.deepEqual(copie(f.syncValeurFile_(undefined)), { horodatage: "", echecs: 0 });
  });
  it("lecture de la file : produits, lignes de runs triées, autres propriétés ignorées", () => {
    const file = copie(f.syncFileDepuisProprietes_({
      "SYNCQ_P|Anna": "10",
      "SYNCQ_R|Anna|20": "11",
      "SYNCQ_R|Anna|17": "12|2",
      "SYNCQ_R|Léa|30": "13",
      "API_SEL": "autre",
      "SYNCQ_R|cassee": "14"
    }));
    assert.deepEqual(file.produits, ["Anna"]);
    assert.deepEqual(file.runs, { Anna: [17, 20], "Léa": [30] });
    assert.equal(file.nb, 4);
    assert.equal(file.valeurs["SYNCQ_R|Anna|17"], "12|2");
  });
  it("nom de fiche contenant « | » : la ligne est lue après le dernier « | »", () => {
    const file = copie(f.syncFileDepuisProprietes_({ "SYNCQ_R|A|B|17": "1" }));
    assert.deepEqual(file.runs, { "A|B": [17] });
  });
  it("file vide", () => assert.equal(f.syncFileDepuisProprietes_({}).nb, 0));
});

describe("Comparaisons pour éviter les écritures inutiles", () => {
  it("quantité : virgule ou point, même nombre", () => assert.equal(f.syncQteEgale_("1,5", 1.5), true));
  it("quantité : vide contre 0 = différent", () => assert.equal(f.syncQteEgale_("", 0), false));
  it("quantité : deux textes identiques", () => assert.equal(f.syncQteEgale_("abc", "abc"), true));

  const artistes = [{ idArtiste: "A1", sheet: "Anna", nom: "Anna B" }];
  const actuel = { statut: "A faire", artistes };
  const rien = { aEcrire: {}, conflits: [] };
  it("run identique : rien à écrire", () => assert.equal(f.syncRunInchange_(actuel, rien, "A faire", artistes), true));
  it("champ modifié dans la fiche : à écrire", () =>
    assert.equal(f.syncRunInchange_(actuel, { aEcrire: { pu: "10:30" }, conflits: [] }, "A faire", artistes), false));
  it("conflit : à réécrire dans la fiche", () =>
    assert.equal(f.syncRunInchange_(actuel, { aEcrire: {}, conflits: ["pu"] }, "A faire", artistes), false));
  it("statut modifié dans la fiche : la fiche reprend celui de l'appli", () =>
    assert.equal(f.syncRunInchange_(actuel, rien, "En Route", artistes), false));
  it("statut vide dans Firestore : ne bloque pas", () =>
    assert.equal(f.syncRunInchange_({ statut: "", artistes }, rien, "A faire", artistes), true));
  it("marqueur de l'appli : à réécrire dans la fiche", () =>
    assert.equal(f.syncRunInchange_({ ...actuel, aSynchroniserSheet: true }, rien, "A faire", artistes), false));
  it("artistes différents : à réécrire", () =>
    assert.equal(f.syncRunInchange_(actuel, rien, "A faire", [{ idArtiste: "B2", sheet: "Bob", nom: "Bob" }]), false));
  it("run inexistant : pas « inchangé »", () => assert.equal(f.syncRunInchange_(null, rien, "A faire", artistes), false));
});

describe("Suppressions dans la fiche", () => {
  const doc = (id, champs) => ({ id, champs: { sheetSyncMs: 1, artistes: [{ sheet: "Anna" }], ...champs } });
  it("run absent de la fiche : retrouvé comme supprimé", () =>
    assert.deepEqual(copie(f.syncRunsDisparus_("Anna", [doc("R1"), doc("R2")], ["R2"])), ["R1"]));
  it("run présent par son groupe : conservé", () =>
    assert.deepEqual(copie(f.syncRunsDisparus_("Anna", [doc("G1")], ["G1"])), []));
  it("run d'une autre fiche : ignoré", () =>
    assert.deepEqual(copie(f.syncRunsDisparus_("Bob", [doc("R1")], [])), []));
  it("run en attente d'écriture dans la fiche : ignoré", () =>
    assert.deepEqual(copie(f.syncRunsDisparus_("Anna", [doc("R1", { aSynchroniserSheet: true })], [])), []));
  it("run importé (jamais écrit par la synchro) : retrouvé aussi", () =>
    assert.deepEqual(copie(f.syncRunsDisparus_("Anna", [doc("R1", { sheetSyncMs: null })], [])), ["R1"]));
  it("produits à archiver : ceux dont l'identifiant est supprimé", () =>
    assert.deepEqual(copie(f.syncProduitsASupprimer_([{ id: "P1" }, { id: "P2" }], ["P2"])), [{ id: "P2" }]));
});
