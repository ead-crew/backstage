// Tests du nombre de personnes (dispNombrePax_, appscript/Dispatch_Moteur.gs), sans Google Apps Script.
// Le fichier .gs ne contient que des fonctions (pas d'appel au chargement) : il est chargé tel quel dans un contexte isolé.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const ici = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(ici, "..", "..", "appscript", "Dispatch_Moteur.gs"), "utf8");
const { dispNombrePax_ } = vm.runInNewContext(source + "\n;({ dispNombrePax_ })", {});

describe("Nombre de personnes à partir du texte du pax", () => {
  it("nombre simple", () => assert.equal(dispNombrePax_("2"), 2));
  it("somme avec +", () => assert.equal(dispNombrePax_("2+1"), 3));
  it("texte avec un nombre", () => assert.equal(dispNombrePax_("3 + chauffeur"), 3));
  it("vide -> 0", () => assert.equal(dispNombrePax_(""), 0));
  it("pas un nombre -> 0", () => assert.equal(dispNombrePax_("?"), 0));
  it("valeur absente -> 0", () => assert.equal(dispNombrePax_(null), 0));
  it("nombre saisi en valeur numérique", () => assert.equal(dispNombrePax_(4), 4));
});
