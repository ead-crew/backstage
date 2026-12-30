// FDR artiste : validation, soundcheck, et contrôle d'accès (Fdr_Champs.gs + Fdr_Serveur.gs exécutés avec des faux services Apps Script).
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const appscript = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "appscript");

function monde() {
  const props = new Map(), cache = new Map(), docs = new Map();
  const hash = x => createHash("sha256").update(x).digest("hex");
  let uuid = 0, essais = 0;
  const ctx = {
    console,
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => (props.has(k) ? props.get(k) : null), setProperty: (k, v) => props.set(k, v),
      deleteProperty: k => props.delete(k), getProperties: () => Object.fromEntries(props) }) },
    CacheService: { getScriptCache: () => ({ get: k => cache.get(k) || null, put: (k, v) => cache.set(k, v), remove: k => cache.delete(k) }) },
    Utilities: { getUuid: () => "0000000" + (++uuid) + "-aaaa-bbbb-cccc-" + hash(String(uuid)).slice(0, 12), formatDate: () => "2027-06-15" },
    apiHash_: x => hash("h" + x), apiHashCode_: x => hash("c" + x), apiEgal_: (a, b) => a === b,
    apiNormaliserCode_: x => String(x || "").trim(), apiTirer_: () => "123456",
    apiBlocRestantMs_: () => (essais >= 5 ? 600000 : 0), apiBlocEchec_: () => essais++, apiBlocEffacer_: () => (essais = 0),
    apiDureeTexte_: () => "10 min", apiLimiteAtteinte_: () => false, secoursEtat_: () => ({ actif: false }),
    dispAvecVerrou_: fn => fn(), importIdDoc_: x => String(x || "").trim().replace(/\//g, "-"),
    syncLireDoc_: c => (docs.has(c) ? { champs: docs.get(c), majLe: "x" } : null),
    syncEcrireLot_: l => { l.forEach(e => (e.supprimer ? docs.delete(e.chemin) : docs.set(e.chemin, { ...docs.get(e.chemin), ...e.champs }))); return true; },
    syncListerDocs_: () => [],
    syncEssayer_: (chemin, calcul) => { const c = calcul(docs.get(chemin) || null); if (c.champs) ctx.syncEcrireLot_([{ chemin, champs: c.champs }]); return c; },
    expDonnees_: () => ({ artistes: [{ idArtiste: "a1", sheet: "A", nom: "Artiste Test", soundcheck: "", comLoges: "SECRET" }, { idArtiste: "a2", sheet: "B", nom: "Autre", soundcheck: "16:00 - 16:30" }],
      runs: [], runners: [], loges: { hotels: {}, crew: [] } }),
    expResponsableRuns_: () => null, expLieu_: x => x, expTelWhatsapp_: x => x,
    DISP_CFG: { STATUT_ANNULE: "Run annulé", NOM_FESTIVAL: "Test" }
  };
  vm.createContext(ctx);
  for (const f of ["Fdr_Champs.gs", "Fdr_Serveur.gs"]) vm.runInContext(readFileSync(join(appscript, f), "utf8"), ctx);
  // Les fonctions renvoient des objets d'un autre contexte : repasser par JSON pour les comparer.
  const appeler = (nom, ...args) => JSON.parse(JSON.stringify(ctx[nom](...args) ?? null));
  const session = id => {
    const acces = appeler("fdrEquipeAcces_", { idArtiste: id });
    return { acces, session: appeler("fdrOuvrir_", { lien: acces.lien, code: acces.code }).session };
  };
  const action = (jeton, fn, params, ecriture = true) => JSON.parse(JSON.stringify(ctx.fdrAvecSession_({ token: jeton, params }, ecriture, ctx[fn])));
  return { appeler, session, action, docs, props };
}

describe("FDR : formulaire", () => {
  const m = monde();
  it("propose le temps de soundcheck seulement sans horaire dans la fiche", () => {
    const a = s => m.appeler("fdrSchemaPour_", s).find(x => x.cle === "technique").champs.some(c => c.cle === "soundcheck_min");
    assert.equal(a(""), true);
    assert.equal(a("16:00 - 16:45"), false);
    assert.equal(m.appeler("fdrDureeCreneau_", "23:45 - 00:15"), 30);
  });
  it("écarte les champs inconnus et les valeurs invalides", () => {
    const technique = m.appeler("fdrSchema_").find(x => x.cle === "technique");
    const v = m.appeler("fdrValider_", technique, { soundcheck_min: "abc", pirate: 1, apporte: [{ objet: "CDJ", qte: "2", x: 1 }, {}] });
    assert.equal(v.soundcheck_min, "");
    assert.equal("pirate" in v, false);
    assert.deepEqual(v.apporte, [{ objet: "CDJ", qte: "2" }]);
  });
});

describe("FDR : accès", () => {
  it("refuse un mauvais code puis bloque après 5 essais", () => {
    const m = monde();
    const { acces } = m.session("a1");
    for (let i = 0; i < 5; i++) assert.equal(m.appeler("fdrOuvrir_", { lien: acces.lien, code: "000000" }).ok, false);
    assert.equal(m.appeler("fdrOuvrir_", { lien: acces.lien, code: acces.code }).ok, false);
  });
  it("ne stocke ni le lien ni le code en clair", () => {
    const m = monde();
    const { acces } = m.session("a1");
    const tout = JSON.stringify([...m.props]);
    assert.equal(tout.includes(acces.lien) || tout.includes('"123456"'), false);
  });
  it("chaque session ne voit que sa FDR, sans les commentaires internes", () => {
    const m = monde();
    const un = m.session("a1"), deux = m.session("a2");
    const res = m.action(un.session, "fdrContenuPage_", { idArtiste: "a2" }, false);
    assert.equal(res.festival.nom, "Artiste Test");
    assert.equal(JSON.stringify(res).includes("SECRET"), false);
    assert.equal(m.action(deux.session, "fdrContenuPage_", {}, false).festival.nom, "Autre");
  });
  it("coupe la session quand l'accès est révoqué ou renouvelé", () => {
    const m = monde();
    const { session } = m.session("a1");
    m.appeler("fdrEquipeRevoquer_", { idArtiste: "a1" });
    assert.equal(m.action(session, "fdrContenuPage_", {}, false).auth, false);
    assert.equal(m.action("jeton-inconnu", "fdrContenuPage_", {}, false).auth, false);
  });
  it("lecture seule après la date limite, et conflit si la version a changé", () => {
    const m = monde();
    const { session } = m.session("a1");
    const p = { section: "loge", valeurs: { serviettes: "4" }, rev: 0 };
    assert.equal(m.action(session, "fdrEnregistrer_", p).rev, 1);
    assert.equal(m.action(session, "fdrEnregistrer_", { ...p, valeurs: { serviettes: "6" } }).conflit, true);
    m.appeler("fdrEquipeLimite_", { idArtiste: "a1", limite: "2027-06-01" });
    assert.equal(m.action(session, "fdrEnregistrer_", { ...p, rev: 1 }).ok, false);
    assert.equal(m.action(session, "fdrContenuPage_", {}, false).lecture, true);
  });
});
