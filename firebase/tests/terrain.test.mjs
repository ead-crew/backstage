// Tests de terrain.js (statuts automatiques par GPS, mode conduite automatique, créneaux de la timeline), sans navigateur.
// Le fichier est chargé dans un contexte isolé avec un faux navigateur et un faux App.
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

const ici = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(ici, "..", "..", "terrain.js"), "utf8");

// Lieux de test : le pick-up et le festival sont à ~11 km l'un de l'autre.
const PU = { nom: "Gare", lat: 47.2, lng: -1.5 };
const FEST = { nom: "Festival", lat: 47.3, lng: -1.5 };
const decale = (lieu, metres) => ({ lat: lieu.lat + metres / 111320, lng: lieu.lng }); // vers le nord

function monde(statutInitial) {
  const stockage = {};
  const appels = [];
  const toasts = [];
  const propositions = []; // bandeaux « passer à … ? » créés
  const runs = [{ key: "r1", statut: statutInitial, lieuPu: PU.nom, lieuDo: FEST.nom, artistes: [] }];
  const etat = { service: true, pause: false, conduite: false, ouvertures: 0 };
  const App = {
    esc: s => String(s), toast: t => toasts.push(t), heureCourte: d => d.toISOString().slice(11, 16),
    jourFestival: () => "2027-07-23", api: async () => ({ ok: true, lieux: [PU, FEST] }),
    secoursActif: () => false, firestoreOuvert: async () => null,
    runsRunner: () => runs,
    appliquerStatut: async (key, statut, opts) => { appels.push({ key, statut, opts }); runs.find(r => r.key === key).statut = statut; return true; },
    serviceActif: () => etat.service, enPause: () => etat.pause, conduiteOuverte: () => etat.conduite,
    ouvrirConduite: () => { etat.conduite = true; etat.ouvertures++; }
  };
  const ctx = {
    App, console, Response: class {}, Donnees: {}, CSS: { escape: s => s },
    navigator: { onLine: false }, localStorage: { getItem: k => (k in stockage ? stockage[k] : null), setItem: (k, v) => { stockage[k] = String(v); }, removeItem: k => { delete stockage[k]; } },
    document: {
      addEventListener() {}, getElementById: () => null, querySelectorAll: () => [],
      createElement: () => { const el = { dataset: {}, remove() {} }; propositions.push(el); return el; },
      body: { appendChild() {} }
    },
    caches: undefined, setInterval() {}, clearInterval() {}
  };
  ctx.window = ctx;
  // lieux déjà connus : pas d'appel réseau
  stockage.ead_lieux = JSON.stringify({ t: Date.now(), lieux: [PU, FEST] });
  vm.runInNewContext(source, ctx);
  return { T: ctx.Terrain, appels, toasts, runs, etat, propositions };
}

let t0 = Date.parse("2027-07-23T14:00:00Z");
const fix = (lieu, dt, extra) => ({ timestamp: (t0 += dt * 1000), coords: Object.assign({ latitude: lieu.lat, longitude: lieu.lng, accuracy: 10, speed: null }, extra) });

describe("Statuts automatiques", () => {
  beforeEach(() => { t0 += 3600000; });

  it("En Route -> Artiste OK : arrivé au pick-up puis reparti (2 positions)", () => {
    const { T, appels } = monde("En Route");
    T.surPosition(fix(PU, 5));                       // première position : suivi « interrompu », rien ne change seul
    T.surPosition(fix(PU, 5));
    T.surPosition(fix(decale(PU, 700), 10));         // reparti (> 550 m)
    assert.equal(appels.length, 0, "une seule position loin du lieu ne suffit pas");
    T.surPosition(fix(decale(PU, 900), 10));
    assert.equal(appels.length, 1);
    assert.equal(appels[0].statut, "Artiste OK");
    assert.equal(appels[0].opts.auto, true);
    assert.equal(appels[0].opts.avant, "En Route");
  });

  it("Artiste OK -> Terminé : jamais automatique, seulement proposé à moins de 500 m", () => {
    const { T, appels, propositions } = monde("Artiste OK");
    T.surPosition(fix(decale(FEST, 5000), 5));
    T.surPosition(fix(decale(FEST, 400), 20));
    assert.equal(appels.length, 0);
    T.surPosition(fix(decale(FEST, 300), 10));
    assert.equal(appels.length, 0);
    assert.equal(propositions.length, 1);
    assert.match(propositions[0].innerHTML, /Terminé/);
  });

  it("à 800 m de la destination : pas de changement", () => {
    const { T, appels } = monde("Artiste OK");
    T.surPosition(fix(decale(FEST, 800), 5));
    T.surPosition(fix(decale(FEST, 800), 5));
    T.surPosition(fix(decale(FEST, 800), 5));
    assert.equal(appels.length, 0);
  });

  it("position imprécise (> 150 m) ignorée", () => {
    const { T, appels } = monde("Artiste OK");
    T.surPosition(fix(decale(FEST, 5000), 5));
    T.surPosition(fix(FEST, 5, { accuracy: 400 }));
    T.surPosition(fix(FEST, 5, { accuracy: 400 }));
    assert.equal(appels.length, 0);
  });

  it("suivi interrompu : l'appli propose au lieu de changer seule", () => {
    const { T, appels, propositions } = monde("Artiste OK");
    T.surPosition(fix(decale(FEST, 5000), 5));
    T.surPosition(fix(decale(FEST, 5000), 5));
    T.surPosition(fix(FEST, 600));                    // 10 min sans position, puis arrivé
    T.surPosition(fix(FEST, 5));
    T.surPosition(fix(FEST, 5));
    assert.equal(appels.length, 0, "aucun changement automatique après un trou de suivi");
    assert.equal(propositions.length, 1, "une seule proposition, pas de répétition");
    assert.match(propositions[0].innerHTML, /Terminé/);
  });

  it("pas de changement automatique si pick-up et destination sont trop proches", () => {
    const { T, appels, runs } = monde("En Route");
    runs[0].lieuDo = PU.nom;
    T.surPosition(fix(PU, 5));
    T.surPosition(fix(PU, 5));
    T.surPosition(fix(decale(PU, 600), 10));
    T.surPosition(fix(decale(PU, 700), 10));
    assert.equal(appels.length, 0);
  });

  it("après « Annuler » d'un Artiste OK automatique, il ne se refait pas seul", async () => {
    const { T, appels, runs } = monde("En Route");
    T.surPosition(fix(PU, 5));
    T.surPosition(fix(PU, 5));
    T.surPosition(fix(decale(PU, 900), 10));
    T.surPosition(fix(decale(PU, 950), 10));
    assert.equal(runs[0].statut, "Artiste OK");
    await T.annuler("r1");
    assert.equal(runs[0].statut, "En Route");
    assert.equal(appels.at(-1).opts.auto, false);
    const avant = appels.length;
    T.surPosition(fix(decale(PU, 1000), 10));
    T.surPosition(fix(decale(PU, 1000), 10));
    T.surPosition(fix(decale(PU, 1000), 10));
    assert.equal(appels.length, avant);
  });
});

describe("Mode conduite automatique", () => {
  beforeEach(() => { t0 += 3600000; });

  it("s'ouvre après 8 s au-dessus de 20 km/h, une seule fois par trajet", () => {
    const { T, etat } = monde("A faire");
    const roule = dt => T.surPosition(fix(PU, dt, { speed: 10 })); // 36 km/h
    roule(2); roule(3); roule(3);
    assert.equal(etat.ouvertures, 0, "moins de 8 s");
    roule(3);
    assert.equal(etat.ouvertures, 1);
    etat.conduite = false;                             // quitté sans le signaler : le trajet continue, pas de réouverture seule
    roule(3); roule(3);
    assert.equal(etat.ouvertures, 1);
  });

  it("ne s'ouvre pas hors service ni en pause", () => {
    const m = monde("A faire");
    m.etat.pause = true;
    for (let i = 0; i < 6; i++) m.T.surPosition(fix(PU, 3, { speed: 12 }));
    assert.equal(m.etat.ouvertures, 0);
  });

  it("quitté à la main : ne se rouvre pas, puis se réarme après 1 min à l'arrêt", () => {
    const { T, etat } = monde("A faire");
    const roule = dt => T.surPosition(fix(PU, dt, { speed: 10 }));
    for (let i = 0; i < 5; i++) roule(3);
    assert.equal(etat.ouvertures, 1);
    etat.conduite = false;
    T.conduiteQuittee();
    for (let i = 0; i < 5; i++) roule(3);
    assert.equal(etat.ouvertures, 1);
    T.surPosition(fix(PU, 5, { speed: 0 }));
    T.surPosition(fix(PU, 70, { speed: 0 }));
    for (let i = 0; i < 5; i++) roule(3);
    assert.equal(etat.ouvertures, 2);
  });
});

describe("Outils", () => {
  const { T } = monde("A faire");
  it("distance : 0,001° de latitude ≈ 111 m", () => {
    assert.ok(Math.abs(T._test.distanceM({ lat: 47, lng: -1 }, { lat: 47.001, lng: -1 }) - 111.2) < 1);
  });
  it("créneau après minuit : la fin passe au lendemain", () => {
    const c = T._test.creneau("2027-07-23", "23:30 - 00:45");
    assert.equal((c.fin - c.debut) / 60000, 75);
  });
  it("créneau sans heure de fin : 1 h", () => {
    const c = T._test.creneau("2027-07-23", "18:00");
    assert.equal((c.fin - c.debut) / 60000, 60);
  });
  it("code pays : « GB Royaume-Uni » -> GB ; texte libre -> vide", () => {
    assert.equal(T._test.codePays("GB Royaume-Uni"), "GB");
    assert.equal(T._test.codePays("Royaume-Uni"), "");
    assert.equal(T._test.drapeauEmoji("FR"), "🇫🇷");
  });
});
