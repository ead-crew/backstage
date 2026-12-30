// Cohérence client <-> serveur : chaque action appelée par l'appli (api("xxx"), App.api("xxx"), appel("xxx")) doit avoir son
// « case "xxx": » dans le routeur d'appscript/Api_Serveur.gs. Évite l'oubli classique : bouton ajouté côté appli, action
// jamais publiée (ou renommée) côté serveur -> « Action inconnue » seulement découverte sur le terrain.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const racine = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const lire = f => readFileSync(join(racine, f), "utf8");

// Le routeur mêle « if (req.action === "x") » (avant connexion, secours) et « case "x": » (switch principal).
const srcServeur = lire("appscript/Api_Serveur.gs");
const serveur = new Set([
  ...srcServeur.matchAll(/case\s+"(\w+)"\s*:/g),
  ...srcServeur.matchAll(/req\.action\s*===\s*"(\w+)"/g)
].map(m => m[1]));
const FICHIERS_CLIENT = ["app.js", "bureau.js", "dispatch.js", "loges.js", "carte.js", "terrain.js", "fdr.js", "fdr_equipe.js"];

describe("actions API appli <-> serveur", () => {
  it("le routeur serveur est bien lu", () => {
    assert.ok(serveur.size > 20, "trop peu d'actions trouvées : le format du routeur a changé ?");
    assert.ok(serveur.has("connexion") && serveur.has("poll"));
  });

  for (const f of FICHIERS_CLIENT) {
    it(f + " n'appelle que des actions connues du serveur", () => {
      const src = lire(f);
      const appelees = new Set([...src.matchAll(/(?:\bapi|\bApp\.api|\bappel)\(\s*"(\w+)"/g)].map(m => m[1]));
      const inconnues = [...appelees].filter(a => !serveur.has(a));
      assert.deepEqual(inconnues, [], "actions appelées mais absentes du routeur : " + inconnues.join(", "));
    });
  }
});
