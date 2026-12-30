/* Côté équipe de la FDR artiste : bloc de la fiche artiste, suivi sur l'accueil (utilisé par bureau.js).
 * Tout passe par l'API (capacité « fdrGestion ») : aucune lecture Firestore. */
"use strict";
const FdrEquipe = (() => {
  const esc = t => String(t === undefined || t === null ? "" : t).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const STATUTS = { aucune: "Non envoyée", attente: "Accès créé, pas encore ouverte", ouverte: "Ouverte, vide", en_cours: "En cours", envoyee: "✅ Validée par l'artiste", modifiee: "✏️ Modifiée depuis la validation" };
  const etats = {}; // idArtiste -> suivi
  let resume = null, resumeLe = 0;

  async function appel(action, params) {
    try {
      const res = await App.api(action, params);
      if (!res.ok) App.toast(res.message || "Échec", true);
      return res;
    } catch (err) {
      App.toast(err.message, true);
      return { ok: false };
    }
  }

  // ----- Fiche artiste -----

  function contenu(id) {
    const s = etats[id];
    if (!s) return `<div class="b-info">Chargement…</div>`;
    const bouton = (a, libelle, gris) => `<button class="bouton${gris ? " gris" : ""}" data-fdr="${a}" data-fdr-id="${esc(id)}">${libelle}</button>`;
    return `<div class="l-kv"><span>Statut</span><b>${STATUTS[s.statut]}</b></div>
      ${s.modifiees.length ? `<div class="alertes">Nouveau depuis ta dernière lecture : ${esc(s.modifiees.join(", "))}</div>` : ""}
      ${s.soundcheckDemande ? `<div class="l-kv"><span>Soundcheck demandé</span><b>${s.soundcheckDemande} min</b></div>` : ""}
      ${s.soundcheckAlerte ? `<div class="alertes">⚠️ ${esc(s.soundcheckAlerte)}</div>` : ""}
      ${s.fichiers ? `<div class="l-kv"><span>Documents joints</span><b>${s.fichiers}</b></div>` : ""}
      <label>Modifiable par l'artiste jusqu'au <input type="date" data-fdr-limite="${esc(id)}" value="${esc(s.limite || "2027-07-01")}"></label>
      <div class="ligne">${bouton("ouvrir", "📋 Ouvrir / saisir / PDF / Word")}${bouton("acces", s.acces ? "🔁 Nouveau lien et code" : "🔗 Créer l'accès", s.acces)}
        ${s.acces ? bouton("revoquer", "⛔ Révoquer", true) : ""}${s.statut === "aucune" ? "" : bouton("effacer", "🗑️ Effacer", true)}</div>`;
  }

  function bloc(id) {
    return `<details class="bloc b-details" data-replie="fdr" open><summary class="b-bloc-titre"><b>📋 FDR en ligne</b></summary><div id="b-fdr" data-id="${esc(id)}">${contenu(id)}</div></details>`;
  }

  function dessiner(id) {
    const z = document.getElementById("b-fdr");
    if (z && z.dataset.id === id) z.innerHTML = contenu(id);
  }

  async function charger(id) {
    const res = await appel("fdrEquipeStatut", { idArtiste: id });
    if (res.ok) etats[id] = res.suivi;
    else etats[id] = { statut: "aucune", modifiees: [], limite: "" };
    dessiner(id);
  }

  // ----- Accueil -----

  function htmlResume() {
    if (!resume) return `<div class="b-info">Chargement…</div>`;
    const groupe = (titre, filtre) => {
      const l = resume.filter(filtre);
      return l.length ? `<div class="b-info">${titre} (${l.length})</div><div class="b-puces">${l.map(x => `<button data-b-aller="artistes" data-b-fiche="${esc(x.id)}">${esc(x.nom)}</button>`).join("")}</div>` : "";
    };
    return (groupe("✏️ Nouveautés à lire", x => x.modifiees.length) + groupe("✅ Validées", x => x.statut === "envoyee" && !x.modifiees.length) +
      groupe("⏳ En attente de l'artiste", x => ["attente", "ouverte", "en_cours"].includes(x.statut) && !x.modifiees.length) +
      groupe("Pas encore envoyées", x => x.statut === "aucune")) || `<div class="b-info">Aucun artiste.</div>`;
  }

  function accueil() {
    if (Date.now() - resumeLe > 300000) {
      resumeLe = Date.now();
      appel("fdrEquipeResume", {}).then(res => {
        if (res.ok) resume = res.liste; else resumeLe = 0;
        const z = document.getElementById("b-fdr-resume");
        if (z && res.ok) z.innerHTML = htmlResume();
      });
    }
    return `<div class="titre-section">FDR artistes</div><div class="bloc" id="b-fdr-resume">${htmlResume()}</div>`;
  }

  // ----- Fenêtre (lien, code, ouverture) -----

  function fenetre(html) {
    fermer();
    const m = document.createElement("div");
    m.id = "fdr-modal";
    m.innerHTML = `<div class="fdr-boite">${html}<button class="bouton gris" data-fdr="fermer">Fermer</button></div>`;
    document.body.appendChild(m);
  }
  function fermer() {
    const m = document.getElementById("fdr-modal");
    if (m) m.remove();
  }
  const adresse = fragment => new URL("fdr.html", location.href.split(/[?#]/)[0]).href + "#" + fragment;

  async function creerAcces(id) {
    const s = etats[id] || {};
    if (s.acces && !confirm("L'ancien lien et l'ancien code ne marcheront plus. Continuer ?")) return;
    const champ = document.querySelector(`[data-fdr-limite="${CSS.escape(id)}"]`);
    const res = await appel("fdrEquipeAcces", { idArtiste: id, limite: champ ? champ.value : "" });
    if (!res.ok) return;
    const lien = adresse("f=" + res.lien);
    const textes = {
      lien: "Bonjour ! Voici votre feuille de route à compléter avant le " + res.limite + " / Please fill in your itinerary form before " + res.limite + " :\n" + lien,
      code: "Votre code d'accès / Your access code : " + res.code
    };
    const wa = x => `<a class="bouton" target="_blank" rel="noopener noreferrer" href="https://wa.me/?text=${encodeURIComponent(x)}">WhatsApp</a>`;
    fenetre(`<h3>Accès FDR</h3><div class="b-info">Affiché une seule fois. Envoie le lien et le code dans deux messages séparés (idéalement par deux canaux).</div>
      <label>Message 1 : lien<textarea rows="4" readonly>${esc(textes.lien)}</textarea></label>${wa(textes.lien)}
      <label>Message 2 : code<textarea rows="2" readonly>${esc(textes.code)}</textarea></label>${wa(textes.code)}`);
    charger(id);
  }

  async function action(a, id) {
    if (a === "fermer") return fermer();
    if (a === "acces") return creerAcces(id);
    if (a === "ouvrir") {
      const res = await appel("fdrEquipeSession", { idArtiste: id });
      if (!res.ok) return;
      fenetre(`<h3>FDR prête</h3><a class="bouton" target="_blank" rel="noopener noreferrer" data-fdr="fermer" href="${esc(adresse("s=" + res.session))}">Ouvrir la FDR</a>`);
      return charger(id);
    }
    const questions = { revoquer: "Couper l'accès de l'artiste (les réponses sont gardées) ?", effacer: "Effacer DÉFINITIVEMENT les réponses, les documents et l'accès ?" };
    if (!confirm(questions[a])) return;
    const res = await appel(a === "revoquer" ? "fdrEquipeRevoquer" : "fdrEquipeEffacer", { idArtiste: id });
    if (res.ok) { resumeLe = 0; charger(id); }
  }

  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("[data-fdr]");
    if (!b) return;
    if (b.tagName === "A") { setTimeout(fermer, 100); return; }
    action(b.dataset.fdr, b.dataset.fdrId);
  });
  document.addEventListener("change", async e => {
    const id = e.target.dataset && e.target.dataset.fdrLimite;
    if (!id || !(etats[id] || {}).acces || !e.target.value) return;
    const res = await appel("fdrEquipeLimite", { idArtiste: id, limite: e.target.value });
    if (res.ok) { etats[id].limite = e.target.value; App.toast("Date limite enregistrée ✓"); }
  });

  return { bloc, charger, accueil, fermer };
})();
window.FdrEquipe = FdrEquipe;
