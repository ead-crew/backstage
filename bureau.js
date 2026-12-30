/* EAD Backstage, lot 2 : pages de préparation sur ordinateur (accueil, artistes + rider, inventaire, todo, comptes).
 * Données en direct depuis Firestore (écoute seulement quand la page est ouverte, cache hors ligne).
 * Les écritures de rider passent par Firestore (file d'attente hors ligne) puis Apps Script les reporte dans la fiche.
 * Les artistes et les comptes s'écrivent côté Apps Script (fiche Google Sheets + Firestore, ou onglet _Comptes App). */
const Bureau = (() => {
  const esc = s => App.esc(s);
  const PAGES = ["accueil", "artistes", "inventaire", "todo", "comptes", "commande"];
  const CATS = ["CATERING", "DRINK", "REPAS", "MATÉRIEL", "FOURNITURE", "LOGE", "HOTEL"];
  const LIMITE_LIGNES = 51; // lignes 17 à 67 de la fiche
  const ROLES = { president: "Président", "creation-rider": "Création rider", admin: "Admin", "dispatch-run": "Dispatch", loges: "Loges", cuisine: "Cuisine", runner: "Runner", media: "Média" };
  const PAYS = ["FR France", "GB Royaume-Uni", "IE Irlande", "DE Allemagne", "ES Espagne", "IT Italie", "PT Portugal", "BE Belgique", "NL Pays-Bas", "CH Suisse",
    "AT Autriche", "SE Suède", "NO Norvège", "DK Danemark", "FI Finlande", "PL Pologne", "CZ Tchéquie", "GR Grèce", "US États-Unis", "CA Canada", "BR Brésil",
    "JM Jamaïque", "AU Australie", "JP Japon", "IL Israël", "MA Maroc", "DZ Algérie", "SN Sénégal", "ZA Afrique du Sud"];
  const G = () => ({ vivant: true, arrets: [] });

  const S = {
    page: "", secours: false, groupe: null, artistes: null, todos: null, inventaire: null,
    riderImporte: {}, recherche: "", jourFiltre: "", fiche: null, ficheGroupe: null, rider: null, riderCharge: false, contact: null,
    invFiltre: "", invCat: "", invArchives: false, invCourses: false, signales: null, comptes: null, erreur: "",
    replies: {}, // blocs de la fiche artiste repliés par l'utilisateur (« rider », « runs »)
    // filtres du bon de commande (liste vide = tout) et colonnes supplémentaires choisies (retenues sur cet appareil)
    cmd: { fournisseurs: [], jour: "", cats: [], artistes: [], colonnes: (() => { try { return JSON.parse(localStorage.getItem("ead_cmd_colonnes") || "[]"); } catch (e) { return []; } })() }
  };

  // ---------- Outils ----------

  const $b = s => document.querySelector("#bureau " + s);
  const norm = s => String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
  const cleProduit = (cat, nom) => cat + "|" + norm(nom);
  const maintenant = () => new Date().toISOString();
  const H24 = /^([01]\d|2[0-3]):[0-5]\d$/;
  const aRole = (...r) => App.aRole(...r);
  const secours = () => App.secoursActif();

  // Image de drapeau (les emojis de drapeau ne s'affichent pas sous Windows). Hors ligne : le code du pays s'affiche à la place.
  function drapeau(code) {
    const c = String(code || "").toUpperCase();
    if (!/^[A-Z]{2}$/.test(c)) return "";
    return `<img class="drapeau" src="https://flagcdn.com/24x18/${c.toLowerCase()}.png" alt="${c}" title="${c}" loading="lazy" onerror="this.replaceWith(document.createTextNode('${c}'))">`;
  }

  // Noms des produits connus pour une catégorie : inventaire (non archivé) + listes déroulantes des riders loges.
  function nomsCat(cat) {
    const d = App.donnees();
    const menus = ((d && d.loges && d.loges.produits) || {})[cat] || [];
    const inv = (S.inventaire || []).filter(p => !p.archive && p.cat === cat).map(p => p.nom);
    return [...new Set(inv.concat(menus))].sort((a, b) => a.localeCompare(b));
  }
  // Listes des cellules de la fiche modèle (validation de données : scène, jour, hôtel, langue), lues une fois côté Apps Script.
  const LANGUES = ["Français", "Anglais", "Espagnol", "Allemand", "Italien", "Portugais", "Néerlandais", "Arabe"];
  const listeFiche = k => (S.listes && S.listes[k]) || [];
  // Hôtels : noms seulement (liste de la fiche, sinon onglet « Infos Hotels »), pas les chambres ni les petits-déjeuners.
  function nomsHotels() {
    const d = App.donnees();
    const l = listeFiche("hotel");
    return l.length ? l : Object.keys((d && d.loges && d.loges.hotels) || {}).sort((a, b) => a.localeCompare(b));
  }
  function nomsScenes() {
    const l = listeFiche("stage");
    const base = l.length ? l.slice() : [...new Set((S.artistes || []).map(x => x.stage).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    if (!base.some(s => norm(s) === "camping")) base.push("Camping");
    return base;
  }
  // Vendredi et samedi seulement, avec les majuscules de la liste de la fiche.
  function optsJours() {
    const l = listeFiche("jourShow").filter(j => ["vendredi", "samedi"].indexOf(norm(j)) !== -1);
    return [["", "—"]].concat((l.length ? l : ["Vendredi", "Samedi"]).map(j => [j, j]));
  }
  // Plusieurs langues possibles : cases à cocher, valeur enregistrée « Français, Anglais ».
  function jetonsLangue(valeur) {
    return String(valeur || "").split(/\s*(?:,|;|\/|\+|&|\bet\b)\s*/i).map(x => x.trim()).filter(Boolean);
  }
  function htmlLangues(valeur) {
    const choisies = jetonsLangue(valeur);
    const base = listeFiche("langue").length ? listeFiche("langue") : LANGUES;
    const autres = choisies.filter(c => !base.some(o => norm(o) === norm(c)));
    return `<div class="large b-langues" id="b-langues"><span>Langue(s)</span><div class="b-chips">${base.map(o =>
      `<label class="b-check"><input type="checkbox" data-b-langue value="${esc(o)}" ${choisies.some(c => norm(c) === norm(o)) ? "checked" : ""}> ${esc(o)}</label>`).join("")}
      <label class="b-check"><input type="checkbox" data-b-langue-autre ${autres.length ? "checked" : ""}> Autre</label></div>
      <input type="text" id="b-langue-autre" placeholder="Autre(s) langue(s), séparées par une virgule" value="${esc(autres.join(", "))}" ${autres.length ? "" : "hidden"}>
      <input type="hidden" name="langue" value="${esc(valeur)}" data-orig="${esc(valeur)}"></div>`;
  }
  // Immatriculations : « AA-123-BB (Camion); CC-456-DD (Van) » dans la cellule L11 ; ici une ligne par véhicule (plaque + type / commentaire).
  function lireImmat(texte) {
    return String(texte || "").split(/[;\n]+/).map(p => {
      const m = p.trim().match(/^([^(]*?)\s*(?:\((.*?)\)?)?\s*$/);
      return m ? { plaque: m[1].trim().toUpperCase(), type: (m[2] || "").trim() } : null;
    }).filter(v => v && v.plaque);
  }
  function ecrireImmat(liste) {
    return liste.filter(v => v.plaque.trim()).map(v => v.plaque.trim().toUpperCase() + (v.type.trim() ? " (" + v.type.trim().replace(/[;()]/g, " ") + ")" : "")).join("; ");
  }
  function htmlLigneImmat(v) {
    return `<div class="b-immat-ligne"><input type="text" data-b-immat-plaque placeholder="AA-123-BB" value="${esc(v.plaque)}" autocomplete="off">
      <input type="text" data-b-immat-type placeholder="Type de véhicule / commentaire" value="${esc(v.type)}" autocomplete="off">
      <button type="button" class="b-icone" data-b-immat-suppr title="Retirer cette immatriculation" aria-label="Retirer">✕</button></div>`;
  }
  function htmlImmat(valeur) {
    const liste = lireImmat(valeur);
    const norme = ecrireImmat(liste);
    return `<div class="large b-immat" id="b-immat"><span>Immatriculations</span>
      <div id="b-immat-lignes">${(liste.length ? liste : [{ plaque: "", type: "" }]).map(htmlLigneImmat).join("")}</div>
      <button type="button" class="bouton gris" data-b-immat-ajout>➕ Ajouter une autre immat</button>
      <input type="hidden" name="immat" value="${esc(norme)}" data-orig="${esc(norme)}"></div>`;
  }
  function recalculerImmat() {
    const z = document.getElementById("b-immat");
    if (!z) return;
    const liste = [...z.querySelectorAll(".b-immat-ligne")].map(l => ({
      plaque: l.querySelector("[data-b-immat-plaque]").value, type: l.querySelector("[data-b-immat-type]").value }));
    z.querySelector("[name=immat]").value = ecrireImmat(liste);
  }

  function recalculerLangues() {
    const z = document.getElementById("b-langues");
    if (!z) return;
    const liste = [...z.querySelectorAll("[data-b-langue]:checked")].map(c => c.value);
    const autre = z.querySelector("[data-b-langue-autre]");
    const champ = document.getElementById("b-langue-autre");
    champ.hidden = !autre.checked;
    if (autre.checked) jetonsLangue(champ.value).forEach(x => liste.push(x));
    z.querySelector("[name=langue]").value = liste.join(", ");
  }
  function majLangues() {
    const z = document.getElementById("b-langues");
    if (!z) return;
    const h = z.querySelector("[name=langue]");
    const orig = h.dataset.orig;
    const nouveau = document.createElement("div");
    nouveau.innerHTML = htmlLangues(h.value);
    z.innerHTML = nouveau.firstElementChild.innerHTML;
    z.querySelector("[name=langue]").dataset.orig = orig;
  }
  // Drapeau automatique d'après la première langue.
  function paysDeLangue(langues) {
    const t = { francais: "FR", anglais: "GB", espagnol: "ES", allemand: "DE", italien: "IT", portugais: "PT", neerlandais: "NL" };
    const p = jetonsLangue(langues)[0];
    return (p && t[norm(p)]) || "";
  }
  async function chargerListes() {
    if (S.listes) return;
    try {
      const res = await App.api("listesFiche");
      if (res.ok) { S.listes = res.listes; majSelectsArtiste(); majLangues(); }
    } catch (err) { /* repli sur les listes locales */ }
  }
  function optionsListe(noms, valeur) {
    const l = noms.slice();
    if (valeur && l.indexOf(valeur) === -1) l.push(valeur);
    return [["", "—"]].concat(l.map(n => [n, n]));
  }
  function codePays(texte) {
    const m = String(texte || "").trim().match(/^([A-Za-z]{2})\b/);
    return m ? m[1].toUpperCase() : "";
  }
  function initiales(nom) {
    return String(nom || "?").split(/\s+/).slice(0, 2).map(x => x.charAt(0).toUpperCase()).join("");
  }
  function ordreJour(j) {
    const i = ["jeudi", "vendredi", "samedi", "dimanche", "lundi"].findIndex(x => norm(j).indexOf(x) !== -1);
    return i === -1 ? 99 : i;
  }
  function arreter(g) {
    if (!g) return;
    g.vivant = false;
    g.arrets.forEach(a => { try { a(); } catch (e) { /* écoute déjà arrêtée */ } });
    g.arrets = [];
  }

  // Écoute Firestore rattachée à un groupe : arrêtée avec lui, même si la base s'ouvre après la fermeture de la page.
  async function ecoute(g, requete, cb) {
    try {
      const db = await App.firestoreOuvert();
      if (!db) { signaler("Base Firestore non connectée."); return; }
      if (!g.vivant) return;
      const arret = Donnees.ecouter(requete(db), snap => { if (g.vivant) cb(snap.documents); }, err => signaler(err.message));
      if (g.vivant) g.arrets.push(arret); else arret();
    } catch (err) {
      signaler(err.message);
    }
  }

  function signaler(texte) {
    S.erreur = texte;
    const e = $b("#b-erreur");
    if (e) { e.textContent = texte ? "⚠️ " + texte : ""; e.hidden = !texte; }
  }

  // Appel Apps Script avec message d'erreur affiché ; renvoie la réponse (ok false en cas d'échec).
  async function appel(action, params, messageOk) {
    try {
      const res = await App.api(action, params);
      if (!res.ok) App.toast(res.message || "Échec", true);
      else if (messageOk) App.toast(messageOk);
      return res;
    } catch (err) {
      App.toast(err.message, true);
      return { ok: false, message: err.message };
    }
  }

  function ouvrirModal(html) {
    const m = $b("#b-modal");
    if (!m) return;
    m.innerHTML = `<div class="b-fond"><div class="b-form">${html}</div></div>`;
    const premier = m.querySelector("input:not([type=hidden]):not([type=checkbox]),select,textarea");
    if (premier) premier.focus();
  }
  function fermerModal() {
    const m = $b("#b-modal");
    if (m) m.innerHTML = "";
  }

  // ---------- Entrée / sortie ----------

  function rendre(vue, page) {
    const cle = page + "|" + secours();
    const racine = document.getElementById("bureau");
    if (S.page === page && S.cle === cle && racine && vue.contains(racine)) return; // pages vivantes : pas de redessin à chaque synchro
    fermer();
    S.page = page;
    S.cle = cle;
    S.secours = secours();
    S.groupe = G();
    vue.innerHTML = `<div id="bureau" class="bureau"><div id="b-erreur" class="b-erreur" hidden></div><div id="b-corps"></div><div id="b-modal"></div></div>`;
    const racine2 = document.getElementById("bureau");
    $b("#b-corps").onclick = clic;
    $b("#b-modal").onclick = clic;
    racine2.addEventListener("input", saisie);
    racine2.addEventListener("change", saisie);
    racine2.addEventListener("submit", e => { e.preventDefault(); soumettre(e.target); });
    racine2.addEventListener("dblclick", e => {
      const td = e.target.closest && e.target.closest("td[data-inv-col]");
      if (td && S.page === "inventaire") modifierCellule(td);
    });
    // « toggle » ne remonte pas : on l'écoute en capture pour garder les blocs repliés de la fiche (Rider, Runs) après un redessin.
    racine2.addEventListener("toggle", e => {
      const cle = e.target.dataset && e.target.dataset.replie;
      if (cle) S.replies[cle] = !e.target.open;
    }, true);
    demarrer();
  }

  function fermer() {
    arreter(S.groupe);
    arreter(S.ficheGroupe);
    S.groupe = S.ficheGroupe = null;
    S.page = S.cle = "";
    S.fiche = null;
    FdrEquipe.fermer();
    S.rider = S.contact = S.signales = S.comptes = null;
    S.artistes = S.todos = S.inventaire = S.riders = null;
    S.erreur = "";
  }

  function demarrer() {
    const g = S.groupe;
    if (S.page === "comptes") { chargerComptes(); return; }
    if (S.secours && (S.page === "inventaire" || S.page === "todo" || S.page === "commande")) { dessiner(); return; }
    if (S.secours) { artistesDepuisApi(); dessiner(); return; }
    if (S.page === "accueil" || S.page === "artistes") ecoute(g, db => db.collection("artistes"), docs => { S.artistes = docs; majListe(); });
    if (S.page === "accueil" && aRole("creation-rider", "admin")) ecoute(g, db => db.collection("todos"), docs => { S.todos = docs; majListe(); });
    // Indicateurs de remplissage des riders (accueil, rôles rider / admin / président) : une lecture par rider, puis seulement les changements.
    if (S.page === "accueil" && aRole("president", "creation-rider", "admin")) ecoute(g, db => db.collection("riders"), docs => { S.riders = docs; majListe(); });
    if (S.page === "inventaire") { chargerEntetes(); ecoute(g, db => db.collection("inventaire"), docs => { S.inventaire = docs; majListe(); }); }
    if (S.page === "todo") ecoute(g, db => db.collection("todos"), docs => { S.todos = docs; majListe(); });
    if (S.page === "commande") {
      // Bon de commande : artistes (jour de show), riders (produits demandés) et inventaire (fournisseur de chaque produit).
      chargerEntetes().then(() => { if (S.page === "commande") majListe(); });
      ecoute(g, db => db.collection("artistes"), docs => { S.artistes = docs; majListe(); });
      ecoute(g, db => db.collection("riders"), docs => { S.riders = docs; majListe(); });
      ecoute(g, db => db.collection("inventaire"), docs => { S.inventaire = docs; majListe(); });
    }
    dessiner();
    if (S.page === "artistes" && S.fichePrevue) { const id = S.fichePrevue; S.fichePrevue = ""; ouvrirFiche(id); }
  }

  // Mode secours : la liste des artistes vient de l'API (lecture seule).
  function artistesDepuisApi() {
    const d = App.donnees();
    S.artistes = ((d && d.artistes) || []).map(a => ({ id: a.idArtiste || a.sheet, nom: a.nom, sheet: a.sheet, stage: a.stage, jourShow: a.jourShow, show: a.show, loge: a.loge, rider: a.rider }));
  }

  function dessiner() {
    const corps = $b("#b-corps");
    if (!corps) return;
    signaler(S.erreur);
    if (S.page === "accueil") corps.innerHTML = htmlAccueil() + (!S.secours && aRole("president", "creation-rider", "admin") ? FdrEquipe.accueil() : "");
    else if (S.page === "artistes" && ordi()) {
      // Vue ordinateur : liste à gauche, fiche à droite (la liste garde sa position de défilement).
      const l = $b("#b-liste"), defil = l ? l.scrollTop : 0;
      corps.innerHTML = `<div class="b-split"><div class="b-gauche" id="b-gauche">${htmlArtistes()}</div>
        <div class="b-droite">${S.fiche ? htmlFiche() : `<div class="vide">Choisis un artiste dans la liste pour voir son rider et ses runs.</div>`}</div></div>`;
      const l2 = $b("#b-liste"); if (l2) l2.scrollTop = defil;
    }
    else if (S.page === "artistes") corps.innerHTML = S.fiche ? htmlFiche() : htmlArtistes();
    else if (S.page === "inventaire") corps.innerHTML = htmlInventaire();
    else if (S.page === "todo") corps.innerHTML = htmlTodo();
    else if (S.page === "comptes") corps.innerHTML = htmlComptes();
    else if (S.page === "commande") corps.innerHTML = htmlCommande();
    if (S.page === "artistes" && S.fiche) majRider();
  }

  // Mise à jour d'une écoute : redessine seulement la zone qui change (les formulaires gardent leur saisie).
  function majListe() {
    if (S.page === "accueil") dessiner();
    else if (S.page === "artistes") { if (S.fiche && !ordi()) return; const z = $b("#b-liste"); if (z) z.innerHTML = htmlListeArtistes(); else dessiner(); }
    else if (S.page === "inventaire") { if (S.invEdition) return; /* cellule en cours de saisie : on ne redessine pas */ const z = $b("#b-liste"); if (z) { z.innerHTML = htmlListeInventaire(); majCompteurInv(); } else dessiner(); }
    else if (S.page === "todo") { const z = $b("#b-liste"); if (z) z.innerHTML = htmlListeTodo(); else dessiner(); }
    else if (S.page === "commande") dessiner();
  }

  // Vue ordinateur : écran large (même seuil que style.css). Un changement de taille redessine la page Artistes.
  const MQ_ORDI = window.matchMedia("(min-width: 1024px)");
  function ordi() { return MQ_ORDI.matches; }
  const onChangementVue = () => { if (S.page === "artistes" || S.page === "accueil") dessiner(); };
  if (MQ_ORDI.addEventListener) MQ_ORDI.addEventListener("change", onChangementVue); else MQ_ORDI.addListener(onChangementVue);

  function indispoSecours() {
    return `<div class="vide">🆘 Mode secours : cette page est indisponible (elle utilise Firestore).<br>Elle revient dès le retour à la normale.</div>`;
  }

  // ---------- Accueil ----------

  function htmlAccueil() {
    const moi = App.moi();
    const tuile = (page, icone, titre, detail) => `<button class="b-tuile" data-b-aller="${page}"><b>${icone}</b><span>${esc(titre)}</span>${detail ? `<small>${esc(detail)}</small>` : ""}</button>`;
    const artistes = S.artistes || [];
    const ouverts = (S.todos || []).filter(t => !t.fait);
    let t = aRole("president", "creation-rider", "admin") ? tuile("artistes", "🎤", "Artistes et riders", S.artistes ? artistes.length + " artiste(s)" : "…") : "";
    if (aRole("creation-rider", "admin")) t += tuile("inventaire", "📦", "Inventaire", "catalogue des produits") + tuile("todo", "📝", "Todo", S.todos ? ouverts.length + " à faire" : "…");
    if (aRole("admin")) t += tuile("comptes", "🔑", "Comptes", "rôles et codes");
    if (aRole("admin", "dispatch-run")) t += tuile("dispatch", "🗂️", "Dispatch", "runs du jour");
    t += tuile("loges", "🎪", "Loges", "préparation et arrivées") + tuile("exports", "🖨️", "Exports", "FDR, riders, repas, plaques") + tuile("moi", "👤", "Réglages", "notifications et compte");
    const parJour = {};
    artistes.forEach(a => { const j = norm(a.jourShow) || "sans jour"; parJour[j] = (parJour[j] || 0) + 1; });
    const jours = Object.keys(parJour).sort((a, b) => ordreJour(a) - ordreJour(b));
    return `<h2 class="b-titre">Bonjour ${esc(String(moi.nom).split(" ")[0])} 👋</h2>
      ${S.secours ? `<div class="b-info">🆘 Mode secours : lecture seule, les compteurs viennent de l'API.</div>` : ""}
      ${htmlIndicateursOrdi(artistes, ouverts)}
      <div class="b-tuiles">${t}</div>
      ${jours.length && aRole("president", "creation-rider", "admin") ? `<div class="titre-section">Artistes par jour</div><div class="b-puces">${jours.map(j => `<button data-b-aller="artistes" data-b-jour="${esc(j)}">${esc(j)} <b>${parJour[j]}</b></button>`).join("")}</div>` : ""}
      ${htmlRidersAccueil(artistes)}
      ${aRole("creation-rider", "admin") && ouverts.length ? `<div class="titre-section">À faire</div><div class="bloc">${ouverts.slice(0, 5).map(x => `<div class="b-todo-ligne">☐ ${esc(x.texte)}</div>`).join("")}
        ${ouverts.length > 5 ? `<button class="bouton gris" data-b-aller="todo">Voir les ${ouverts.length} tâches</button>` : ""}</div>` : ""}`;
  }

  // Cartes d'indicateurs du tableau de bord (visibles seulement sur ordinateur, voir style.css).
  function htmlIndicateursOrdi(artistes, ouverts) {
    const carte = (page, valeur, libelle) => `<button class="b-stat" data-b-aller="${page}"><b>${esc(valeur)}</b><span>${esc(libelle)}</span></button>`;
    let c = aRole("president", "creation-rider", "admin") ? carte("artistes", S.artistes ? artistes.length : "…", "artistes") : "";
    if (S.riders && !S.secours && aRole("president", "creation-rider", "admin")) {
      const rempli = {};
      S.riders.forEach(r => { if (Array.isArray(r.produits) && r.produits.length) rempli[r.id] = true; });
      const n = artistes.filter(a => rempli[a.id]).length;
      c += carte("artistes", n + " / " + artistes.length, "riders remplis");
    }
    if (aRole("creation-rider", "admin")) c += carte("todo", S.todos ? ouverts.length : "…", "todo à faire");
    const d = App.donnees();
    if (d && d.runs && aRole("admin", "dispatch-run")) {
      const auj = d.runs.filter(r => r.statut !== "Run annulé").length;
      c += carte("dispatch", auj, "runs");
    }
    return `<div class="b-stats">${c}</div>`;
  }

  // Remplissage des riders : vides, en cours, proches de la limite de la fiche (45 à 51 lignes), pleins.
  function htmlRidersAccueil(artistes) {
    if (S.secours || !aRole("president", "creation-rider", "admin")) return "";
    if (!S.riders) return `<div class="titre-section">Riders</div><div class="vide">Chargement…</div>`;
    const nb = {};
    S.riders.forEach(r => { nb[r.id] = Array.isArray(r.produits) ? r.produits.length : 0; });
    const lignes = artistes.map(a => ({ a, n: nb[a.id] || 0 }));
    const vides = lignes.filter(x => !x.n);
    const proches = lignes.filter(x => x.n >= 45);
    const encours = lignes.length - vides.length;
    const chip = (x, txt) => `<button data-b-aller="artistes" data-b-fiche="${esc(x.a.id)}">${esc(x.a.nom)} <b>${txt}</b></button>`;
    return `<div class="titre-section">Riders</div>
      <div class="b-puces"><span>✅ ${encours} rempli(s) <b>/ ${lignes.length}</b></span><span>⚪ ${vides.length} vide(s)</span><span>⚠️ ${proches.length} proche(s) de la limite</span></div>
      ${vides.length ? `<div class="b-info">Riders vides</div><div class="b-puces">${vides.slice(0, 12).map(x => chip(x, "0")).join("")}${vides.length > 12 ? `<span>… +${vides.length - 12}</span>` : ""}</div>` : ""}
      ${proches.length ? `<div class="b-info">Proches de la limite (${LIMITE_LIGNES} lignes)</div><div class="b-puces">${proches.map(x => chip(x, x.n + "/" + LIMITE_LIGNES)).join("")}</div>` : ""}`;
  }

  // ---------- Artistes ----------

  function htmlArtistes() {
    const peutCreer = aRole("president", "creation-rider", "admin") && !S.secours;
    const jours = [...new Set((S.artistes || []).map(a => norm(a.jourShow)).filter(Boolean))].sort((a, b) => ordreJour(a) - ordreJour(b));
    return `<div class="b-barre"><input id="b-recherche" type="search" placeholder="Rechercher un artiste…" value="${esc(S.recherche)}">
      ${peutCreer ? `<button class="bouton" data-b-nouvel-artiste>➕ Nouvel artiste</button>` : ""}</div>
      <div class="b-puces"><button class="${S.jourFiltre ? "" : "actif"}" data-b-jour="">Tous</button>${jours.map(j => `<button class="${S.jourFiltre === j ? "actif" : ""}" data-b-jour="${esc(j)}">${esc(j)}</button>`).join("")}</div>
      <div id="b-liste" class="b-liste">${htmlListeArtistes()}</div>`;
  }

  function artistesFiltres() {
    const r = norm(S.recherche);
    return (S.artistes || []).filter(a => (!S.jourFiltre || norm(a.jourShow) === S.jourFiltre) && (!r || norm(a.nom).indexOf(r) !== -1 || norm(a.stage).indexOf(r) !== -1))
      .sort((a, b) => ordreJour(a.jourShow) - ordreJour(b.jourShow) || String(a.nom).localeCompare(String(b.nom)));
  }

  function htmlListeArtistes() {
    if (!S.artistes) return `<div class="vide">Chargement…</div>`;
    const liste = artistesFiltres();
    if (!liste.length) return `<div class="vide">Aucun artiste.</div>`;
    return liste.map(a => `<button class="b-artiste${S.fiche === a.id ? " sel" : ""}" data-b-ouvrir="${esc(a.id)}"><span class="l-avatar petit">${esc(initiales(a.nom))}</span>
      <span class="b-a-texte"><b>${esc(a.nom)} ${drapeau(a.pays)}</b><small>${esc([a.jourShow, a.stage, a.show].filter(Boolean).join(" · "))}</small></span></button>`).join("");
  }

  // ----- Fiche artiste : infos, rider, runs -----

  function artisteOuvert() {
    return (S.artistes || []).find(a => a.id === S.fiche) || null;
  }

  function ouvrirFiche(id) {
    S.fiche = id;
    S.rider = null;
    S.riderCharge = false;
    S.contact = null;
    arreter(S.ficheGroupe);
    const g = S.ficheGroupe = G();
    if (!S.secours) {
      ecouteInventaireFiche(g);
      chargerListes();
      ecoute(g, db => db.collection("riders").where(firebase.firestore.FieldPath.documentId(), "==", id), docs => {
        S.rider = docs[0] || null;
        S.riderCharge = true;
        // Rider jamais envoyé dans l'appli : on le reprend une fois depuis la fiche Google Sheets.
        if (!S.rider && S.fiche === id && !S.riderImporte[id]) importerRiderDepuisFiche(id);
        majRider();
      });
      if (aRole("president", "creation-rider", "admin")) FdrEquipe.charger(id);
      if (aRole("president", "creation-rider", "admin")) ecoute(g, db => db.collection("contacts").where(firebase.firestore.FieldPath.documentId(), "==", id), docs => { S.contact = docs[0] || {}; remplirContact(); });
    }
    dessiner();
    window.scrollTo(0, 0);
  }

  // L'inventaire alimente les listes de produits du rider et les listes loge / hôtel du formulaire artiste.
  function ecouteInventaireFiche(g) {
    ecoute(g, db => db.collection("inventaire"), docs => { S.inventaire = docs; majRider(); majSelectsArtiste(); });
  }

  function ouvrirNouvelArtiste() {
    S.fiche = "nouveau";
    arreter(S.ficheGroupe);
    const g = S.ficheGroupe = G();
    if (!S.secours) { ecouteInventaireFiche(g); chargerListes(); }
    dessiner();
    window.scrollTo(0, 0);
  }

  // Quand l'inventaire arrive après le formulaire : remplit les listes loge et hôtel sans perdre le choix en cours.
  function majSelectsArtiste() {
    const listes = {
      stage: () => optionsListe(nomsScenes()), jourShow: optsJours,
      loge: () => optionsListe(nomsCat("LOGE")), hotel: () => optionsListe(nomsHotels())
    };
    Object.keys(listes).forEach(nom => {
      const s = document.querySelector(`#b-form-artiste [name="${nom}"]`);
      if (!s) return;
      const orig = s.dataset.orig || "";
      const voulu = s.value || orig;
      let opts = listes[nom]();
      if (voulu && !opts.some(o => norm(o[0]) === norm(voulu))) opts = opts.concat([[voulu, voulu]]);
      const m = opts.find(o => o[0] && norm(o[0]) === norm(voulu));
      s.innerHTML = opts.map(o => `<option value="${esc(o[0])}">${esc(o[1])}</option>`).join("");
      s.value = m ? m[0] : "";
      if (m && orig && norm(orig) === norm(m[0])) s.dataset.orig = m[0]; // même valeur, majuscules près : pas de modification
    });
  }

  async function importerRiderDepuisFiche(id) {
    S.riderImporte[id] = true;
    const res = await appel("riderImporter", { idArtiste: id });
    if (!res.ok) { S.riderImporte[id] = false; return; }
    App.toast(res.produits ? res.produits + " produit(s) repris de la fiche Google Sheets" : "Rider vide dans la fiche");
    // Firestore livre ensuite le rider tout seul (écoute en direct).
  }

  function fermerFiche() {
    arreter(S.ficheGroupe);
    S.ficheGroupe = null;
    S.fiche = null;
    dessiner();
  }

  function champ(nom, libelle, valeur, options) {
    const o = options || {};
    const attr = o.h24 ? ` data-h24 inputmode="numeric" maxlength="5" placeholder="HH:MM" pattern="([01][0-9]|2[0-3]):[0-5][0-9]"` : "";
    // Valeur ancienne hors liste (« Vendredi ») : gardée comme option, sinon l'enregistrement l'effacerait.
    if (o.select && valeur) {
      const proche = o.select.find(x => x[0] === valeur) || o.select.find(x => x[0] && norm(x[0]) === norm(valeur)); // « samedi » = « Samedi »
      if (proche) valeur = proche[0]; else o.select = o.select.concat([[valeur, valeur]]);
    }
    if (o.select) return `<label>${esc(libelle)}<select name="${nom}" data-orig="${esc(valeur)}">${o.select.map(x => `<option value="${esc(x[0])}" ${x[0] === valeur ? "selected" : ""}>${esc(x[1])}</option>`).join("")}</select></label>`;
    if (o.zone) return `<label class="large">${esc(libelle)}<textarea name="${nom}" rows="${o.lignes || 2}" data-orig="${esc(valeur)}">${esc(valeur)}</textarea></label>`;
    return `<label>${esc(libelle)}<input name="${nom}" value="${esc(valeur)}" data-orig="${esc(valeur)}"${attr}${o.liste ? ` list="${o.liste}"` : ""}></label>`;
  }

  function htmlFormArtiste(a, nouveau) {
    const dec = t => { const p = String(t || "").split(/\s*-\s*/); return [p[0] || "", p[1] || ""]; };
    const [sd, sf] = dec(a.show);
    const [cd, cf] = dec(a.soundcheck);
    const d = App.donnees();
    return `<form id="b-form-artiste" data-b-artiste="${nouveau ? "" : esc(a.id)}">
      <div class="b-grille">
        ${champ("nom", "Nom", a.nom || "")}
        ${htmlLangues(a.langue || "")}
        ${champ("jourShow", "Jour du show", a.jourShow || "", { select: optsJours() })}
        ${champ("stage", "Scène", a.stage || "", { select: optionsListe(nomsScenes()) })}
        ${champ("loge", "Loge (liste de l'inventaire)", a.loge || "", { select: optionsListe(nomsCat("LOGE")) })}
        ${champ("showDebut", "Show : début", sd, { h24: true })}
        ${champ("showFin", "Show : fin", sf, { h24: true })}
        ${champ("soundDebut", "Soundcheck : début", cd, { h24: true })}
        ${champ("soundFin", "Soundcheck : fin", cf, { h24: true })}
        ${champ("getIn", "Get-in", a.getIn || "", { h24: true })}
        ${champ("installation", "Installation", a.installation || "", { h24: true })}
        ${champ("backstage", "Backstage", a.backstage || "", { h24: true })}
        ${champ("hotel", "Hôtel", a.hotel || "", { select: optionsListe(nomsHotels()) })}
        ${champ("vehicule", "Véhicule", a.vehicule || "")}
        ${htmlImmat(a.immat || "")}
        ${aRole("president", "creation-rider", "admin") ? `<span id="b-contacts" class="b-contacts">${champ("tel", "Téléphone (WhatsApp)", "")}${champ("infosContact", "Autres contacts / emails", "", { zone: true, lignes: 5 })}</span>` : ""}
        ${champ("comRuns", "Commentaires runs", a.comRuns || "", { zone: true })}
        ${champ("comLoges", "Commentaires loges / cuisine", a.comLoges || "", { zone: true })}
        ${champ("autres", "Autres commentaires (allergies : à écrire aussi dans le rider)", a.autres || "", { zone: true })}
      </div>
      <div class="ligne"><button class="bouton" type="submit">${nouveau ? "Créer l'artiste et sa fiche" : "Enregistrer les infos"}</button>
        ${nouveau ? `<button class="bouton gris" type="button" data-b-retour>Annuler</button>` : ""}</div>
      <div class="b-info">${nouveau ? "La fiche Google Sheets est créée à partir de l'onglet modèle." : "Enregistré dans la fiche Google Sheets et dans l'app."}</div>
    </form>`;
  }

  // Les téléphones arrivent d'une collection séparée : on remplit les champs sans écraser une saisie en cours.
  function remplirContact() {
    const c = S.contact || {};
    [["tel", c.tel], ["infosContact", c.infosContact]].forEach(([n, v]) => {
      const el = document.querySelector(`#b-form-artiste [name="${n}"]`);
      if (el && el !== document.activeElement && el.value === el.dataset.orig) { el.value = v || ""; el.dataset.orig = v || ""; }
    });
  }

  function htmlFiche() {
    if (S.fiche === "nouveau") {
      return `<div class="l-tete"><button class="l-retour" data-b-retour>‹</button><div><h2>Nouvel artiste</h2></div></div><div class="bloc">${htmlFormArtiste({}, true)}</div>`;
    }
    const a = artisteOuvert() || { id: S.fiche, nom: S.fiche };
    const lecture = S.secours || !aRole("president", "creation-rider", "admin");
    return `<div class="l-tete"><button class="l-retour" data-b-retour>‹</button><span class="l-avatar grand">${esc(initiales(a.nom))}</span>
        <div><h2>${esc(a.nom)} ${drapeau(a.pays)}</h2><div class="info">${esc([a.jourShow, a.stage, a.show].filter(Boolean).join(" · "))}</div></div></div>
      <details class="bloc b-details"><summary>ℹ️ Infos de l'artiste${lecture ? " (lecture seule)" : ""}</summary>${lecture ? htmlInfosLecture(a) : htmlFormArtiste(a, false)}</details>
      <details class="bloc b-details" data-replie="rider" ${S.replies.rider ? "" : "open"}><summary class="b-bloc-titre"><b>🍽️ Rider</b><span id="b-rider-compte" class="b-info"></span></summary><div id="b-rider"></div></details>
      ${S.secours ? "" : `<details class="bloc b-details" data-replie="runs" ${S.replies.runs ? "" : "open"}><summary class="b-bloc-titre"><b>🚐 Runs</b>${aRole("dispatch-run", "creation-rider", "admin") ? `<button class="bouton" data-b-run>➕ Run</button>` : ""}</summary><div id="b-runs">${htmlRuns(a)}</div></details>`}
      ${!S.secours && aRole("president", "creation-rider", "admin") ? FdrEquipe.bloc(a.id) : ""}`;
  }

  function htmlInfosLecture(a) {
    const ligne = (l, v) => v ? `<div class="l-kv"><span>${l}</span><b>${esc(v)}</b></div>` : "";
    return ligne("Show", a.show) + ligne("Soundcheck", a.soundcheck) + ligne("Get-in", a.getIn) + ligne("Hôtel", a.hotel) + ligne("Loge", a.loge) + ligne("Immatriculations", ecrireImmat(lireImmat(a.immat))) +
      ligne("Commentaires loges", a.comLoges) + ligne("Commentaires runs", a.comRuns) + ligne("Autres", a.comAutres);
  }

  // ----- Rider -----

  function produitsRider() {
    if (S.secours) return ((artisteOuvert() || {}).rider || []).map((p, i) => ({ id: "s" + i, cat: p.cat, produit: p.produit, qte: p.qte, com: p.com, fait: p.fait }));
    return ((S.rider && S.rider.produits) || []).slice();
  }

  function indexInventaire() {
    if (!S.inventaire) return null;
    const idx = {};
    S.inventaire.forEach(p => { if (!p.archive) idx[cleProduit(p.cat, p.nom)] = true; });
    // Les listes déroulantes des riders loges comptent aussi comme « connues ».
    CATS.forEach(c => nomsCat(c).forEach(n => (idx[cleProduit(c, n)] = true)));
    return idx;
  }

  function majRider() {
    const z = document.getElementById("b-rider");
    if (!z) return;
    const lecture = S.secours;
    const produits = produitsRider();
    const idx = indexInventaire();
    const n = produits.length;
    const compte = document.getElementById("b-rider-compte");
    if (compte) compte.textContent = n + " / " + LIMITE_LIGNES + " lignes";
    const focus = document.activeElement && document.activeElement.id;
    const filtre = z.dataset.cat || "";
    const liste = produits.filter(p => !filtre || p.cat === filtre);
    const lignes = CATS.filter(c => liste.some(p => p.cat === c)).map(c =>
      `<div class="b-cat-titre">${esc(c)}</div>` + liste.filter(p => p.cat === c).map(p => htmlProduit(p, idx, lecture)).join(""));
    const autres = liste.filter(p => CATS.indexOf(p.cat) === -1);
    const corps = (lignes.join("") + autres.map(p => htmlProduit(p, idx, lecture)).join("")) ||
      `<div class="vide">${S.riderCharge || lecture ? "Rien de demandé pour l'instant." : "Chargement…"}</div>`;
    const entete = `<div class="b-puces"><button class="${filtre ? "" : "actif"}" data-b-cat="">Tout</button>${CATS.map(c => `<button class="${filtre === c ? "actif" : ""}" data-b-cat="${esc(c)}">${esc(c)}</button>`).join("")}</div>`;
    if (!z.dataset.pret) {
      z.dataset.pret = "1";
      z.innerHTML = `${lecture ? `<div class="b-info">Mode secours : riders en lecture seule.</div>` : htmlAjout()}<div id="b-r-filtres"></div><div id="b-r-lignes"></div>${lecture ? "" : htmlCopie()}`;
      majDatalist();
    }
    document.getElementById("b-r-filtres").innerHTML = entete;
    document.getElementById("b-r-lignes").innerHTML = corps;
    if (focus) { const f = document.getElementById(focus); if (f && f !== document.activeElement) f.focus(); }
    majDatalist();
  }

  function htmlProduit(p, idx, lecture) {
    const hors = idx && !idx[cleProduit(p.cat, p.produit)];
    return `<div class="b-prod ${p.fait ? "fait" : ""}"><span class="b-coche">${p.fait ? "✓" : ""}</span>
      <div class="b-nom"><b>${esc(p.produit)}</b>${hors ? ` <em class="b-hors" title="Produit absent de l'inventaire : signalé à creation-rider / admin">hors inventaire</em>` : ""}${p.com ? `<small>${esc(p.com)}</small>` : ""}</div>
      ${lecture ? `<span class="b-qte-fixe">${p.qte !== "" && p.qte != null ? "×" + esc(p.qte) : ""}</span>` : `<div class="b-qte"><button data-b-qte="-1" data-b-id="${esc(p.id)}" aria-label="Moins">−</button><span>${p.qte !== "" && p.qte != null ? esc(p.qte) : "–"}</span><button data-b-qte="1" data-b-id="${esc(p.id)}" aria-label="Plus">+</button></div>
      <button class="b-icone" data-b-editer="${esc(p.id)}" aria-label="Modifier">✏️</button><button class="b-icone" data-b-suppr="${esc(p.id)}" aria-label="Supprimer">🗑️</button>`}</div>`;
  }

  function htmlAjout() {
    return `<form class="b-ajout" id="b-form-ajout">
      <select name="cat">${CATS.map(c => `<option>${esc(c)}</option>`).join("")}</select>
      <input name="produit" list="b-produits" placeholder="Produit (recherche dans l'inventaire)" autocomplete="off" required>
      <input name="qte" type="number" step="any" min="0" inputmode="decimal" placeholder="Qté">
      <input name="com" placeholder="Commentaire (allergies, marque…)">
      <button class="bouton" type="submit">Ajouter</button>
      <div class="b-rapides">${[1, 2, 3, 5, 10, 20].map(n => `<button type="button" data-b-rapide="${n}">${n}</button>`).join("")}</div>
      <datalist id="b-produits"></datalist><div class="b-info" id="b-ajout-info"></div></form>`;
  }

  function htmlCopie() {
    const autres = (S.artistes || []).filter(a => a.id !== S.fiche).sort((a, b) => String(a.nom).localeCompare(String(b.nom)));
    return `<details class="b-copie"><summary>📋 Copier le rider d'un autre artiste</summary>
      <div class="ligne"><select id="b-copie-source">${autres.map(a => `<option value="${esc(a.id)}">${esc(a.nom)}</option>`).join("")}</select>
      <button class="bouton gris" data-b-copier>Ajouter ses produits</button></div>
      <div class="b-info">Ajoute les produits qui manquent, sans effacer ni modifier l'existant.</div></details>`;
  }

  // Liste de suggestions : produits de l'inventaire dans la catégorie choisie (ou dans le formulaire de modification).
  function majDatalist(cat) {
    const dl = document.getElementById("b-produits");
    if (!dl) return;
    const f = document.getElementById("b-form-ajout");
    const c = cat || (f && f.cat.value);
    // Même source que les riders loges (listes déroulantes du classeur), complétée par l'inventaire.
    dl.innerHTML = (c ? nomsCat(c) : [...new Set(CATS.flatMap(nomsCat))]).map(n => `<option value="${esc(n)}">`).join("");
  }

  function prochainId(produits) {
    const prefixe = S.fiche + "-P";
    let max = 0;
    produits.forEach(p => { if (String(p.id).indexOf(prefixe) === 0) max = Math.max(max, parseInt(String(p.id).slice(prefixe.length), 10) || 0); });
    return prefixe + String(max + 1).padStart(3, "0");
  }

  function ecrireRider(produits, messageOk) {
    const a = artisteOuvert();
    const id = S.fiche;
    const sheet = (a && a.sheet) || (S.rider && S.rider.sheet) || "";
    // Données locales mises à jour tout de suite (cache Firestore) ; hors ligne, l'envoi attend le réseau.
    const p = Donnees.ecrire("riders/" + id, { idArtiste: id, sheet, produits, aSynchroniserSheet: true });
    p.then(() => { appel("riderSynchroniser", { idArtiste: id }); }, err => App.toast("Rider non enregistré : " + err.message, true));
    if (messageOk) App.toast(messageOk + (navigator.onLine ? "" : " (envoi au retour du réseau)"));
  }

  function nouvelleLigne(produits, v) {
    const t = maintenant();
    return { id: prochainId(produits), cat: v.cat, produit: v.produit, qte: v.qte, com: v.com || "", fait: false,
      champsMaj: { cat: t, produit: t, qte: t, com: t, fait: t } };
  }

  function ajouterProduit(f) {
    const produits = produitsRider();
    const v = { cat: f.cat.value, produit: f.produit.value.replace(/\s+/g, " ").trim(), qte: f.qte.value === "" ? "" : Number(f.qte.value), com: f.com.value.trim() };
    if (!v.produit) return;
    if (v.qte !== "" && !(v.qte >= 0)) { App.toast("Quantité invalide.", true); return; }
    const existant = produits.find(p => cleProduit(p.cat, p.produit) === cleProduit(v.cat, v.produit));
    if (existant) {
      const t = maintenant();
      existant.qte = (Number(existant.qte) || 0) + (v.qte === "" ? 1 : v.qte);
      existant.champsMaj = Object.assign({}, existant.champsMaj, { qte: t });
      if (v.com && existant.com !== v.com) { existant.com = existant.com ? existant.com + " · " + v.com : v.com; existant.champsMaj.com = t; }
      ecrireRider(produits, "Déjà dans le rider : quantité augmentée");
    } else {
      if (produits.length >= LIMITE_LIGNES) { App.toast("La fiche est pleine (" + LIMITE_LIGNES + " lignes) : regroupe des produits avant d'en ajouter.", true); return; }
      produits.push(nouvelleLigne(produits, v));
      const idx = indexInventaire();
      const hors = idx && !idx[cleProduit(v.cat, v.produit)];
      ecrireRider(produits, hors ? "Ajouté, mais hors inventaire : signalé" : "Ajouté ✓");    }
    f.produit.value = ""; f.qte.value = ""; f.com.value = "";
    f.produit.focus();
  }

  function changerQte(id, delta) {
    const produits = produitsRider();
    const p = produits.find(x => x.id === id);
    if (!p) return;
    p.qte = Math.max(0, (Number(p.qte) || 0) + delta);
    p.champsMaj = Object.assign({}, p.champsMaj, { qte: maintenant() });
    ecrireRider(produits);
  }

  function modalProduit(id) {
    const p = produitsRider().find(x => x.id === id);
    if (!p) return;
    ouvrirModal(`<form id="b-form-produit" data-b-id="${esc(id)}"><h3>Modifier le produit</h3>
      <label>Catégorie<select name="cat">${CATS.map(c => `<option ${c === p.cat ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></label>
      <label>Produit<input name="produit" list="b-produits" value="${esc(p.produit)}" required></label>
      <label>Quantité<input name="qte" type="number" step="any" min="0" value="${p.qte === "" || p.qte == null ? "" : esc(p.qte)}"></label>
      <label>Commentaire<input name="com" value="${esc(p.com)}"></label>
      <div class="ligne"><button class="bouton" type="submit">Enregistrer</button><button class="bouton gris" type="button" data-b-fermer>Annuler</button></div></form>`);
  }

  function enregistrerProduit(f) {
    const produits = produitsRider();
    const p = produits.find(x => x.id === f.dataset.bId);
    if (!p) return;
    const v = { cat: f.cat.value, produit: f.produit.value.replace(/\s+/g, " ").trim(), qte: f.qte.value === "" ? "" : Number(f.qte.value), com: f.com.value.trim() };
    if (!v.produit) return;
    const t = maintenant();
    p.champsMaj = Object.assign({}, p.champsMaj);
    Object.keys(v).forEach(k => { if (String(p[k] == null ? "" : p[k]) !== String(v[k])) { p[k] = v[k]; p.champsMaj[k] = t; } });
    ecrireRider(produits, "Modifié ✓");
    fermerModal();
  }

  function supprimerProduit(id) {
    const produits = produitsRider();
    const p = produits.find(x => x.id === id);
    if (!p || !confirm("Supprimer « " + p.produit + " » du rider ? (une copie est gardée dans les archives)")) return;
    ecrireRider(produits.filter(x => x.id !== id), "Supprimé");
  }

  async function copierRider() {
    const source = document.getElementById("b-copie-source").value;
    if (!source) return;
    const db = await App.firestoreOuvert().catch(() => null);
    if (!db) { App.toast("Firestore non connecté.", true); return; }
    let doc;
    try { doc = await db.collection("riders").doc(source).get(); } catch (err) { App.toast("Lecture impossible : " + err.message, true); return; }
    const autres = (doc.exists && doc.data().produits) || [];
    const produits = produitsRider();
    const connus = {};
    produits.forEach(p => (connus[cleProduit(p.cat, p.produit)] = true));
    let ajoutes = 0, trop = 0;
    autres.forEach(x => {
      if (connus[cleProduit(x.cat, x.produit)]) return;
      if (produits.length >= LIMITE_LIGNES) { trop++; return; }
      produits.push(nouvelleLigne(produits, { cat: x.cat, produit: x.produit, qte: x.qte === undefined ? "" : x.qte, com: x.com || "" }));
      connus[cleProduit(x.cat, x.produit)] = true;
      ajoutes++;
    });
    if (!ajoutes) { App.toast(trop ? "La fiche est pleine : rien n'a été copié." : "Rien à ajouter : tous les produits sont déjà là."); return; }
    ecrireRider(produits, ajoutes + " produit(s) copié(s)" + (trop ? ", " + trop + " refusé(s) (fiche pleine)" : ""));
  }

  // ----- Runs de l'artiste (création sans quitter la page) -----

  function htmlRuns(a) {
    const d = App.donnees();
    const runs = ((d && d.runs) || []).filter(r => r.artistes.some(x => x.sheet === a.sheet)).sort(App.parDebut);
    if (!runs.length) return `<div class="b-info">Aucun run pour cet artiste.</div>`;
    const editable = aRole("dispatch-run", "creation-rider", "admin");
    // Même présentation que les produits du rider : infos à gauche, ✏️ modifier et 🗑️ annuler à droite.
    return runs.map(r => {
      const t = Dispatch.transportDe(r.commentaire);
      const annule = r.statut === "Run annulé";
      return `<div class="b-prod b-run ${annule ? "annule" : ""}"><div class="l-run"><b>${esc((r.jour || "").slice(0, 3))} ${esc(r.pu)}${r.do ? " → " + esc(r.do) : ""}</b>
        <span>${esc(App.court(r.lieuPu))} → ${esc(App.court(r.lieuDo))}${t ? ` · ${t.vol ? "✈️ Vol" : "🚆 Train"} ${esc(t.num)}` : ""}</span><span class="puce">${esc(r.statut || "")}${r.runner && r.runner !== "TODO" ? " · " + esc(r.runner) : ""}</span></div>
        ${editable ? `<button class="b-icone" data-b-run-edit="${esc(r.key)}" aria-label="Modifier ce run">✏️</button>${annule ? "" : `<button class="b-icone" data-b-run-suppr="${esc(r.key)}" aria-label="Annuler ce run">🗑️</button>`}` : ""}</div>`;
    }).join("");
  }

  // 🗑️ : le run n'est pas effacé de la fiche, il passe en « Run annulé » (le runner et l'admin sont prévenus, comme au dispatch).
  async function annulerRun(cle) {
    const r = ((App.donnees() || {}).runs || []).find(x => x.key === cle);
    const a = artisteOuvert();
    if (!r || !a) return;
    const qui = r.artistes.length > 1 ? " Run partagé : il sera annulé pour tous les artistes de la voiture." : "";
    if (!confirm("Annuler le run " + r.pu + " " + App.court(r.lieuPu) + " → " + App.court(r.lieuDo) + " ?" + qui)) return;
    const champs = { sens: r.sens, jour: r.jour, pu: r.pu, do: r.do, lieuPu: r.lieuPu, lieuDo: r.lieuDo, pax: r.pax,
      statut: "Run annulé", runner: !r.runner || r.runner === "TODO" ? "" : r.runner, commentaire: r.commentaire };
    const res = await App.ecrire("enregistrerRun", { key: r.key, etag: r.etag, artistes: r.artistes, champs }, "Run annulé");
    if (res.ok) { const z = document.getElementById("b-runs"); if (z) z.innerHTML = htmlRuns(a); }
  }

  function modalRun(edit) {
    const d = App.donnees();
    if (!d) return;
    const r = edit || { sens: "", jour: "", pu: "", do: "", lieuPu: "", lieuDo: d.lieuFestival, pax: "", statut: "", runner: "", commentaire: "" };
    const lieux = v => `<option value=""></option>` + (v && d.lieux.indexOf(v) === -1 ? [v] : []).concat(d.lieux).map(l => `<option value="${esc(l)}" ${l === v ? "selected" : ""}>${esc(l)}</option>`).join("");
    const sel = (liste, v) => liste.map(s => `<option ${s === v ? "selected" : ""}>${esc(s)}</option>`).join("");
    const runners = (d.runners || []).filter(x => x.type !== "A attribuer").map(x => x.nom);
    const vide = !r.runner || r.runner === "TODO";
    const transp = Dispatch.transportDe(r.commentaire);
    ouvrirModal(`<form id="b-form-run"><h3>${edit ? "Modifier le run" : "Nouveau run"} · ${esc((artisteOuvert() || {}).nom)}</h3>${edit ? `<input type="hidden" name="cle" value="${esc(edit.key)}">` : ""}
      <div class="b-grille">
      <label>Sens<select name="sens">${sel(d.sens, r.sens)}</select></label>
      <label>Jour du pick-up<select name="jour"><option value="">auto</option>${d.jours.map(j => `<option value="${esc(j.cle)}" ${j.cle === r.jour ? "selected" : ""}>${esc(j.cle)}</option>`).join("")}</select></label>
      <label>Pick-up<input name="pu" data-h24 inputmode="numeric" maxlength="5" placeholder="HH:MM" value="${esc(r.pu)}" required></label>
      <label>Drop-off (vide = estimé)<input name="do" data-h24 inputmode="numeric" maxlength="5" placeholder="HH:MM" value="${esc(r.do)}"></label>
      <label>Lieu pick-up<select name="lieuPu">${lieux(r.lieuPu)}</select></label>
      <label>Lieu drop-off<select name="lieuDo">${lieux(r.lieuDo)}</select></label>
      <label>Personnes<input name="pax" placeholder="2" value="${esc(r.pax || "")}"></label>
      <label>Statut<select name="statut">${sel(d.statuts, r.statut || d.statuts[0])}</select></label>
      <label>Runner<select name="runner"><option value="">À attribuer</option>${sel(runners, vide ? "" : r.runner)}</select></label>
      <label>Vol / train<select name="transType"><option value="">—</option><option value="vol" ${transp && transp.vol ? "selected" : ""}>✈️ Vol</option><option value="train" ${transp && !transp.vol ? "selected" : ""}>🚆 Train</option></select></label>
      <label>Numéro<input name="transNum" maxlength="8" placeholder="AF1234 ou 6201" value="${esc(transp ? transp.num : "")}"></label>
      <label class="large">Commentaire<input name="commentaire" value="${esc(transp ? Dispatch.commentaireAvecTransport(r.commentaire, "", "") : r.commentaire || "")}"></label></div>
      <div class="ligne"><button class="bouton" type="submit">${edit ? "Enregistrer" : "Ajouter le run"}</button><button class="bouton gris" type="button" data-b-fermer>Annuler</button></div>
      <div class="b-info">${edit ? "Un run partagé est modifié pour tous les artistes de la voiture. Le numéro de vol ou de train est ajouté au début du commentaire." : "Le run est écrit dans la fiche, le runner se choisit ensuite au dispatch."}</div></form>`);
  }

  async function enregistrerRun(f) {
    const a = artisteOuvert();
    const edit = f.cle ? ((App.donnees() || {}).runs || []).find(x => x.key === f.cle.value) : null;
    const c = { sens: f.sens.value, jour: f.jour.value, pu: f.pu.value, do: f.do.value, lieuPu: f.lieuPu.value, lieuDo: f.lieuDo.value, pax: f.pax.value,
      statut: f.statut.value, runner: f.runner.value,
      commentaire: Dispatch.commentaireAvecTransport(f.commentaire.value, f.transType.value, f.transNum.value) };
    if (!H24.test(c.pu) || (c.do && !H24.test(c.do))) { App.toast("Heures au format 24 h : 14:30.", true); return; }
    if (!c.lieuPu || !c.lieuDo) { App.toast("Choisis les deux lieux.", true); return; }
    if (!a || !a.sheet) { App.toast("Fiche introuvable pour cet artiste.", true); return; }
    if (f.cle && !edit) { App.toast("Ce run n'existe plus : recharge la page.", true); return; }
    fermerModal();
    App.toast(edit ? "Enregistrement du run…" : "Ajout du run…");
    const res = edit
      ? await App.ecrire("enregistrerRun", { key: edit.key, etag: edit.etag, artistes: edit.artistes, champs: c }, "Run modifié dans la fiche")
      : await App.ecrire("ajouterRun", { sheet: a.sheet, champs: c }, "Run ajouté dans la fiche");
    if (res.ok) { const z = document.getElementById("b-runs"); if (z) z.innerHTML = htmlRuns(a); }
  }

  // ----- Enregistrement des infos artiste -----

  async function enregistrerArtiste(f) {
    const id = f.dataset.bArtiste;
    const champs = {};
    [...f.elements].forEach(el => {
      if (!el.name) return;
      let v = el.value.trim();
      if (!id || v !== String(el.dataset.orig == null ? "" : el.dataset.orig).trim()) champs[el.name] = v;
    });
    // Drapeau automatique d'après la première langue (sans écraser un pays déjà connu).
    const ex = id ? (S.artistes || []).find(x => x.id === id) : null;
    if (champs.langue && !(ex && ex.pays)) {
      const p = paysDeLangue(champs.langue);
      if (p) champs.pays = p;
    }
    if (!id && !champs.nom) { App.toast("Indique le nom de l'artiste.", true); return; }
    for (const k of ["showDebut", "showFin", "soundDebut", "soundFin", "getIn", "installation", "backstage"]) {
      if (champs[k] && !H24.test(champs[k])) { App.toast("Heure au format 24 h (14:30) : " + k, true); return; }
    }
    if (id && !Object.keys(champs).length) { App.toast("Rien n'a changé."); return; }
    const bouton = f.querySelector("[type=submit]");
    if (!id) {
      // Création : le formulaire reste verrouillé le temps de la création, mais l'utilisateur peut changer de page.
      bouton.disabled = true;
      App.toast("Création de l'artiste en cours…");
      const res = await appel("artisteEnregistrer", { id, champs }, "Artiste créé ✓ (fiche Google Sheets créée)");
      if (f.isConnected) bouton.disabled = false;
      if (res.ok && f.isConnected && !S.fiche) ouvrirFiche(res.id);
      return;
    }
    // Modification : on considère les valeurs enregistrées tout de suite, le formulaire reste utilisable.
    const anciens = {};
    [...f.elements].forEach(el => { if (el.name && champs[el.name] !== undefined) { anciens[el.name] = el.dataset.orig; el.dataset.orig = champs[el.name]; } });
    App.toast("Enregistrement en cours…");
    const res = await appel("artisteEnregistrer", { id, champs }, "Infos enregistrées ✓");
    if (!res.ok) [...f.elements].forEach(el => { if (el.name && el.name in anciens) el.dataset.orig = anciens[el.name]; });
  }

  // ---------- Inventaire ----------

  function htmlInventaire() {
    if (S.secours) return indispoSecours();
    return `<div class="b-barre"><input id="b-inv-recherche" type="search" placeholder="Rechercher un produit…" value="${esc(S.invFiltre)}">
      <select id="b-inv-cat"><option value="">Toutes catégories</option>${CATS.map(c => `<option ${S.invCat === c ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></div>
      <div class="b-puces"><button class="${S.invArchives ? "actif" : ""}" data-b-archives>🗄️ Archivés</button>
        <button data-b-signales>🔍 Produits hors inventaire</button><span id="b-inv-compte" class="b-info"></span></div>
      <div class="ligne"><button class="bouton" data-b-produit-modifier="">➕ Nouveau produit</button></div>
      <div id="b-signales"></div>
      <div id="b-liste" class="b-liste">${htmlListeInventaire()}</div>
      <div class="b-info">Catalogue seulement : pas de suivi de stock. Chaque produit est aussi écrit dans l'onglet _INVENTAIRE du classeur. Renommer un produit le renomme aussi dans tous les riders.</div>
      <div class="ligne"><button class="bouton gris" data-b-importer>📥 Synchroniser depuis l'onglet _INVENTAIRE</button></div>`;
  }

  function inventaireFiltre() {
    const r = norm(S.invFiltre);
    return (S.inventaire || []).filter(p => !!p.archive === S.invArchives && (!S.invCat || p.cat === S.invCat) && (!S.invCourses || p.courses) && (!r || norm(p.nom).indexOf(r) !== -1))
      .sort((a, b) => CATS.indexOf(a.cat) - CATS.indexOf(b.cat) || a.nom.localeCompare(b.nom));
  }

  function majCompteurInv() {
    const e = $b("#b-inv-compte");
    if (e) e.textContent = S.inventaire ? inventaireFiltre().length + " produit(s)" : "";
  }

  function htmlListeInventaire() {
    if (!S.inventaire) return `<div class="vide">Chargement…</div>`;
    const liste = inventaireFiltre();
    if (!liste.length) return `<div class="vide">${S.inventaire.length ? "Aucun produit." : "Inventaire vide : appuie sur « Synchroniser depuis l'onglet _INVENTAIRE » en bas de page."}</div>`;
    // Les en-têtes de l'onglet _INVENTAIRE donnent les colonnes du tableau ; on les charge une fois, puis on redessine.
    if (!S.invEntetes && !S.invEntetesDemandes) {
      S.invEntetesDemandes = true;
      chargerEntetes().then(() => { if (S.page === "inventaire" && S.invEntetes) { const z = $b("#b-liste"); if (z) z.innerHTML = htmlListeInventaire(); } });
    }
    const MAX = 250;
    const e = S.invEntetes || [];
    const valeur = (p, i) => i === 0 ? p.cat : i === 3 ? p.nom : ((p.valeurs || [])[i] || "");
    // Colonnes : catégorie (A), nom (D), et chaque autre colonne qui a un titre et au moins une valeur dans l'inventaire.
    let cols = e.map((h, i) => i).filter(i => i === 0 || i === 3 || (e[i] && (S.inventaire || []).some(p => valeur(p, i))));
    if (!e.length) cols = [0, 3];
    const titre = i => i === 0 ? (e[0] || "Catégorie") : i === 3 ? (e[3] || "Produit") : e[i];
    const lignes = liste.slice(0, MAX).map(p => `<tr class="${p.archive ? "archive" : ""}">${cols.map(i => `<td${i === 3 ? ` class="nom"` : ""} data-inv-id="${esc(p.id)}" data-inv-col="${i}" title="Double-clic pour modifier">${esc(valeur(p, i))}</td>`).join("")}
      <td class="actions">${p.cat === "REPAS" ? `<select data-b-service="${esc(p.id)}" title="Proposé dans la FDR artiste">${[["", "FDR : non"], ["entree", "Entrée"], ["plat", "Plat"], ["dessert", "Dessert"]].map(o => `<option value="${o[0]}"${(p.fdrService || "") === o[0] ? " selected" : ""}>${o[1]}</option>`).join("")}</select>` : ""}<button class="b-icone" data-b-produit-modifier="${esc(p.id)}" title="Modifier" aria-label="Modifier">✏️</button>
        <button class="b-icone" data-b-archiver="${esc(p.id)}" title="${p.archive ? "Restaurer" : "Archiver"}" aria-label="${p.archive ? "Restaurer" : "Archiver"}">${p.archive ? "♻️" : "🗄️"}</button></td></tr>`).join("");
    return `<div class="b-tableau"><table class="b-table"><thead><tr>${cols.map(i => `<th>${esc(titre(i))}</th>`).join("")}<th></th></tr></thead><tbody>${lignes}</tbody></table></div>` +
      (liste.length > MAX ? `<div class="b-info">${liste.length - MAX} produits de plus : affine la recherche.</div>` : "");
  }

  // Colonnes autres que catégorie et nom, en une ligne (fournisseur, prix…).
  function autresValeurs(p) {
    const e = S.invEntetes || [];
    return (p.valeurs || []).map((v, i) => (i === 0 || i === 3 || !v ? "" : (e[i] ? e[i] + " : " : "") + v)).filter(Boolean).slice(0, 4).join(" · ");
  }

  async function chargerEntetes() {
    if (S.invEntetes) return;
    const res = await appel("inventaireEntetes", {});
    if (res.ok) S.invEntetes = res.entetes;
    else signaler(res.message);
  }

  // Formulaire d'un produit : une case par colonne de l'onglet _INVENTAIRE (A = catégorie, D = nom).
  async function modalProduitInventaire(id, saisie) {
    await chargerEntetes();
    const e = S.invEntetes;
    if (!e) return;
    const p = id ? (S.inventaire || []).find(x => x.id === id) : null;
    if (id && !p) return;
    const v = (p && p.valeurs ? p.valeurs.slice() : []);
    if (p) { v[0] = p.cat; v[3] = p.nom; }
    if (saisie) saisie.forEach((x, i) => { v[i] = x; });
    const champs = e.map((h, i) => {
      const val = v[i] || "";
      const libelle = h || "Colonne " + (i + 1);
      if (i === 0) return `<label>${esc(libelle || "Catégorie")}<select name="c0" required><option value=""></option>${CATS.map(c => `<option ${c === val ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></label>`;
      if (norm(h).indexOf("fournisseur") !== -1) return `<label>${esc(libelle)}<input name="c${i}" value="${esc(val)}" list="b-fournisseurs" autocomplete="off" placeholder="Choisir ou écrire un nouveau"></label>`;
      return `<label>${esc(libelle)}${i === 3 ? " *" : ""}<input name="c${i}" value="${esc(val)}" ${i === 3 ? "required" : ""}></label>`;
    }).join("");
    const iF = e.findIndex(h => norm(h).indexOf("fournisseur") !== -1);
    const fournisseurs = iF === -1 ? [] : [...new Set((S.inventaire || []).map(x => String((x.valeurs || [])[iF] || "").trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const listeF = `<datalist id="b-fournisseurs">${fournisseurs.map(x => `<option value="${esc(x)}">`).join("")}</datalist>`;
    ouvrirModal(`<form id="b-form-inv" data-b-id="${esc(id || "")}"><h3>${id ? "Modifier le produit" : "Nouveau produit"}</h3>
      <div class="b-grille">${champs}</div>${listeF}
      <div class="ligne"><button class="bouton" type="submit">Enregistrer</button><button class="bouton gris" type="button" data-b-fermer>Annuler</button></div>
      <div class="b-info">Écrit dans l'onglet _INVENTAIRE du classeur et dans l'app.${id ? " Si le nom change, il change aussi dans tous les riders." : ""}</div></form>`);
  }

  // Modification directe d'une case du tableau (double-clic) : Entrée ou clic ailleurs enregistre, Échap annule.
  // Le produit est écrit comme avec le formulaire (onglet _INVENTAIRE + app) ; un nom changé est aussi changé dans les riders.
  async function modifierCellule(td) {
    if (S.invEdition || S.secours) return;
    const p = (S.inventaire || []).find(x => x.id === td.dataset.invId);
    const col = Number(td.dataset.invCol);
    if (!p) return;
    await chargerEntetes();
    const n = (S.invEntetes || []).length;
    if (!n || col >= n) return;
    const v = (p.valeurs || []).slice();
    for (let i = 0; i < n; i++) if (v[i] == null) v[i] = "";
    v[0] = p.cat; v[3] = p.nom;
    const avant = String(v[col] || "");
    S.invEdition = true;
    const champ = col === 0
      ? `<select>${CATS.map(c => `<option ${c === avant ? "selected" : ""}>${esc(c)}</option>`).join("")}</select>`
      : `<input value="${esc(avant)}">`;
    td.innerHTML = champ;
    td.classList.add("edition");
    const c = td.firstElementChild;
    c.focus();
    if (c.select) c.select();
    let fini = false;
    const terminer = async valider => {
      if (fini) return;
      fini = true;
      const apres = c.value.trim();
      S.invEdition = false;
      td.classList.remove("edition");
      if (!valider || apres === avant.trim() || (col === 3 && !apres)) { td.textContent = avant; return; }
      td.textContent = apres; // affichage tout de suite ; si l'enregistrement échoue, la liste revient à l'état réel
      v[col] = apres;
      const res = await appel("inventaireEnregistrer", { id: p.id, valeurs: v }, "Case enregistrée ✓");
      if (!res.ok) { const z = $b("#b-liste"); if (z) z.innerHTML = htmlListeInventaire(); }
    };
    c.addEventListener("keydown", e => {
      if (e.key === "Enter") { e.preventDefault(); terminer(true); }
      else if (e.key === "Escape") { e.preventDefault(); terminer(false); }
    });
    c.addEventListener("blur", () => terminer(true));
  }

  async function enregistrerInventaire(f) {
    const n = S.invEntetes.length;
    const valeurs = [];
    for (let i = 0; i < n; i++) valeurs.push(f.elements["c" + i] ? f.elements["c" + i].value.trim() : "");
    const id = f.dataset.bId;
    fermerModal();
    App.toast("Enregistrement du produit…");
    const res = await appel("inventaireEnregistrer", { id, valeurs }, "Produit enregistré ✓");
    if (!res.ok) modalProduitInventaire(id, valeurs); // échec : on rouvre le formulaire avec la saisie
  }

  async function importerInventaire() {
    if (!confirm("Copier l'onglet _INVENTAIRE (et les listes déroulantes) dans l'app ? Les produits déjà présents sont mis à jour, sans doublon.")) return;
    App.toast("Import en cours…");
    const res = await appel("inventaireImporter", {});
    if (res.ok) App.toast(res.ajoutes + " ajouté(s), " + res.misAJour + " mis à jour");
  }

  // Produits présents dans des riders mais absents de l'inventaire : lecture de tous les riders, à la demande seulement.
  async function chercherSignales() {
    const z = $b("#b-signales");
    z.innerHTML = `<div class="b-info">Lecture des riders…</div>`;
    const db = await App.firestoreOuvert().catch(() => null);
    if (!db) { z.innerHTML = `<div class="b-info">Firestore non connecté.</div>`; return; }
    try {
      const snap = await db.collection("riders").get();
      if (!snap.metadata.fromCache) Donnees.compter(snap.size);
      const idx = indexInventaire() || {};
      const trouves = {};
      snap.forEach(d => (d.data().produits || []).forEach(p => {
        const k = cleProduit(p.cat, p.produit);
        if (idx[k]) return;
        const t = trouves[k] = trouves[k] || { cat: p.cat, nom: p.produit, artistes: [] };
        const a = (S.artistes || []).find(x => x.id === d.id);
        t.artistes.push(a ? a.nom : d.id);
      }));
      S.signales = Object.keys(trouves).map(k => trouves[k]).sort((a, b) => CATS.indexOf(a.cat) - CATS.indexOf(b.cat) || a.nom.localeCompare(b.nom));
      afficherSignales();
    } catch (err) {
      z.innerHTML = `<div class="b-info">Lecture impossible : ${esc(err.message)}</div>`;
    }
  }

  function afficherSignales() {
    const z = $b("#b-signales");
    if (!z) return;
    const l = S.signales || [];
    z.innerHTML = l.length ? `<div class="bloc b-signales"><b>Hors inventaire (${l.length})</b>
      ${l.map((p, i) => `<div class="b-prod"><div class="b-nom"><b>${esc(p.nom)}</b><small>${esc(p.cat)} · ${esc(p.artistes.join(", "))}</small></div>
        <button class="bouton" data-b-ajouter-signale="${i}">Ajouter à l'inventaire</button></div>`).join("")}
      <button class="bouton gris" data-b-tout-signale>Tout ajouter</button></div>` : `<div class="b-info">✅ Aucun produit hors inventaire.</div>`;
  }

  function ajouterSignales(liste) {
    liste.forEach(p => Donnees.ajouter("inventaire", { nom: p.nom, cat: p.cat, archive: false, courses: false, creeLe: maintenant() })
      .catch(err => App.toast("Refusé : " + err.message, true)));
    S.signales = (S.signales || []).filter(p => liste.indexOf(p) === -1);
    afficherSignales();
    App.toast(liste.length + " produit(s) ajouté(s) à l'inventaire");
  }

  // ---------- Bon de commande ----------
  // Produits des riders regroupés par fournisseur (colonne « Fournisseur » de _INVENTAIRE), quantités additionnées.
  // Filtres : fournisseur, jour de show, catégorie, artiste (liste vide = tout). Sortie : écran, copie, Google Doc / PDF, Google Sheet.

  const SANS_FOURNISSEUR = "Sans fournisseur";

  function fournisseursConnus() {
    const i = (S.invEntetes || []).findIndex(h => norm(h).indexOf("fournisseur") !== -1);
    const idx = {}, noms = new Set(), produits = {};
    (S.inventaire || []).forEach(p => {
      produits[cleProduit(p.cat, p.nom)] = p;
      const f = i === -1 ? "" : String((p.valeurs || [])[i] || "").trim();
      if (f) { idx[cleProduit(p.cat, p.nom)] = f; noms.add(f); }
    });
    return { idx, noms: [...noms].sort((a, b) => a.localeCompare(b)), colonne: i, produits };
  }

  // Colonnes de _INVENTAIRE proposables en plus : celles qui ont un titre et au moins une valeur, hors catégorie (A), nom (D) et fournisseur.
  function colonnesSupplementaires() {
    const e = S.invEntetes || [];
    const { colonne } = fournisseursConnus();
    return e.map((h, i) => ({ h: String(h || "").trim(), i })).filter(c => c.h && c.i !== 0 && c.i !== 3 && c.i !== colonne &&
      (S.inventaire || []).some(p => String((p.valeurs || [])[c.i] || "").trim()));
  }

  // Colonnes choisies qui existent encore dans l'onglet (un titre renommé disparaît du choix).
  function colonnesChoisies() {
    const dispo = colonnesSupplementaires().map(c => c.h);
    return (S.cmd.colonnes || []).filter(h => dispo.indexOf(h) !== -1);
  }

  function enregistrerColonnes() {
    try { localStorage.setItem("ead_cmd_colonnes", JSON.stringify(S.cmd.colonnes)); } catch (e) { /* stockage plein : pas grave */ }
  }

  function calculerCommande() {
    const f = S.cmd;
    const { idx, produits } = fournisseursConnus();
    const extras = colonnesSupplementaires().filter(c => colonnesChoisies().indexOf(c.h) !== -1);
    const artistes = {};
    (S.artistes || []).forEach(a => { artistes[a.id] = a; });
    const lignes = {};
    let nbRiders = 0;
    (S.riders || []).forEach(r => {
      const a = artistes[r.id];
      if (f.artistes.length && !(a && f.artistes.indexOf(a.id) !== -1)) return;
      if (f.jour && !(a && norm(a.jourShow).indexOf(norm(f.jour)) !== -1)) return;
      nbRiders++;
      (r.produits || []).forEach(p => {
        if (!p.produit) return;
        if (f.cats.length && f.cats.indexOf(p.cat) === -1) return;
        const four = idx[cleProduit(p.cat, p.produit)] || SANS_FOURNISSEUR;
        if (f.fournisseurs.length && f.fournisseurs.indexOf(four) === -1) return;
        const l = lignes[four + "|" + cleProduit(p.cat, p.produit)] = lignes[four + "|" + cleProduit(p.cat, p.produit)] ||
          { four, cat: p.cat, produit: p.produit, total: 0, sans: 0, artistes: [],
            extras: extras.map(c => String(((produits[cleProduit(p.cat, p.produit)] || {}).valeurs || [])[c.i] || "").trim()) };
        const n = parseFloat(String(p.qte == null ? "" : p.qte).replace(",", "."));
        if (isNaN(n)) l.sans++; else l.total += n;
        const nom = a ? a.nom : r.id;
        if (l.artistes.indexOf(nom) === -1) l.artistes.push(nom);
      });
    });
    const groupes = {};
    Object.keys(lignes).forEach(k => { const l = lignes[k]; (groupes[l.four] = groupes[l.four] || []).push(l); });
    const liste = Object.keys(groupes)
      // « Sans fournisseur » en dernier : c'est ce qu'il reste à rattacher.
      .sort((a, b) => (a === SANS_FOURNISSEUR) - (b === SANS_FOURNISSEUR) || a.localeCompare(b))
      .map(four => ({ fournisseur: four,
        lignes: groupes[four].sort((a, b) => CATS.indexOf(a.cat) - CATS.indexOf(b.cat) || a.produit.localeCompare(b.produit)) }));
    return { groupes: liste, nbRiders };
  }

  function texteQte(l) {
    const fmt = n => String(Math.round(n * 100) / 100).replace(".", ",");
    if (l.sans && !l.total) return "à préciser";
    return fmt(l.total) + (l.sans ? " + ?" : "");
  }

  function resumeFiltres() {
    const f = S.cmd;
    return [f.fournisseurs.length ? "Fournisseur : " + f.fournisseurs.join(", ") : "", f.jour ? "Jour : " + f.jour : "",
      f.cats.length ? "Catégories : " + f.cats.join(", ") : "",
      f.artistes.length ? "Artistes : " + f.artistes.map(id => ((S.artistes || []).find(a => a.id === id) || {}).nom || id).join(", ") : ""]
      .filter(Boolean).join(" · ") || "Tous les produits, tous les artistes";
  }

  function htmlCommande() {
    const retour = `<div class="l-tete"><button class="l-retour" data-b-aller="exports">‹</button><div><h2>🧾 Bon de commande</h2><div class="info">Produits des riders à commander, par fournisseur</div></div></div>`;
    if (S.secours) return retour + indispoSecours();
    if (!S.riders || !S.artistes || !S.inventaire) return retour + `<div class="vide">Chargement des riders…</div>`;
    const f = S.cmd;
    const { noms, colonne } = fournisseursConnus();
    const choix = noms.concat([SANS_FOURNISSEUR]);
    const jours = [...new Set(S.artistes.map(a => String(a.jourShow || "").trim()).filter(Boolean))].sort((a, b) => ordreJour(a) - ordreJour(b));
    const puce = (attr, valeur, actif, libelle) => `<button class="${actif ? "actif" : ""}" ${attr}="${esc(valeur)}">${esc(libelle || valeur)}</button>`;
    const artistesTries = S.artistes.slice().sort((a, b) => String(a.nom).localeCompare(String(b.nom)));
    const colsDispo = colonnesSupplementaires();
    const colsActives = colonnesChoisies();
    const { groupes, nbRiders } = calculerCommande();
    const nbLignes = groupes.reduce((n, g) => n + g.lignes.length, 0);
    const horsInv = groupes.find(g => g.fournisseur === SANS_FOURNISSEUR);
    const alerteColonne = colonne === -1 && S.invEntetes
      ? `<div class="b-erreur">⚠️ Aucune colonne « Fournisseur » dans l'onglet _INVENTAIRE : tous les produits sont « ${SANS_FOURNISSEUR} ».</div>` : "";

    const filtres = `<div class="bloc"><b>Filtres</b>
      <div class="b-info">Rien de sélectionné = tout. Les produits d'un même nom sont additionnés entre les artistes.</div>
      <div class="b-titre-filtre">Fournisseur</div><div class="b-puces">${choix.map(n => puce("data-b-cmd-four", n, f.fournisseurs.indexOf(n) !== -1)).join("")}</div>
      <div class="b-titre-filtre">Catégorie</div><div class="b-puces">${CATS.map(c => puce("data-b-cmd-cat", c, f.cats.indexOf(c) !== -1)).join("")}</div>
      <div class="b-grille"><label>Jour de show<select id="b-cmd-jour"><option value="">Tous</option>${jours.map(j => `<option ${j === f.jour ? "selected" : ""}>${esc(j)}</option>`).join("")}</select></label></div>
      <details class="b-details" data-replie="cmdArt" ${S.replies.cmdArt === false ? "open" : ""}><summary>Artistes ${f.artistes.length ? "(" + f.artistes.length + " choisi" + (f.artistes.length > 1 ? "s" : "") + ")" : "(tous)"}</summary>
        <div class="b-chips">${artistesTries.map(a => `<label class="b-check"><input type="checkbox" data-b-cmd-art="${esc(a.id)}" ${f.artistes.indexOf(a.id) !== -1 ? "checked" : ""}> ${esc(a.nom)}</label>`).join("")}</div></details>
      <div class="ligne"><button class="bouton gris" data-b-cmd-reset>Réinitialiser les filtres</button></div>
      ${colsDispo.length ? `<div class="b-titre-filtre">Colonnes en plus (code produit, unité, prix… : colonnes de _INVENTAIRE)</div>
        <div class="b-puces">${colsDispo.map(c => puce("data-b-cmd-col", c.h, colsActives.indexOf(c.h) !== -1)).join("")}</div>` : ""}</div>`;

    const blocs = groupes.map((g, i) => `<div class="bloc"><div class="b-bloc-titre"><b>${esc(g.fournisseur)}${g.fournisseur === SANS_FOURNISSEUR ? " ⚠️" : ""}</b>
        <span class="b-info">${g.lignes.length} produit(s)</span><button class="bouton gris" data-b-cmd-copier="${i}">📋 Copier</button></div>
      <div class="b-tableau"><table class="b-table"><thead><tr><th>Catégorie</th><th>Produit</th>${colsActives.map(h => `<th>${esc(h)}</th>`).join("")}<th>Quantité</th></tr></thead><tbody>${g.lignes.map(l =>
        `<tr title="${esc(l.artistes.join(", "))}"><td>${esc(l.cat)}</td><td class="nom">${esc(l.produit)}</td>${l.extras.map(v => `<td>${esc(v)}</td>`).join("")}<td>${esc(texteQte(l))}</td></tr>`).join("")}</tbody></table></div></div>`).join("");

    const exports = nbLignes ? `<div class="bloc"><b>Exporter ce bon</b>
      <div class="b-info">Un Google Doc + PDF (une page par fournisseur) ou un Google Sheet (un onglet « Tout » et un onglet par fournisseur), dans le dossier « Exports » du Drive.</div>
      <div class="ligne"><button class="bouton" data-b-cmd-export="doc">📄 PDF / Google Doc</button><button class="bouton gris" data-b-cmd-export="sheet">📊 Google Sheet</button></div>
      <div id="b-cmd-sortie">${S.cmd.sortie || ""}</div></div>` : "";

    return retour + alerteColonne + filtres +
      `<div class="b-info">${nbLignes} ligne(s) · ${groupes.length} fournisseur(s) · ${nbRiders} rider(s) pris en compte${horsInv ? " · " + horsInv.lignes.length + " produit(s) sans fournisseur" : ""}</div>` +
      (blocs || `<div class="vide">Aucun produit pour ces filtres.</div>`) + exports;
  }

  // Ligne d'export : catégorie, produit, colonnes en plus, quantité (même ordre que l'écran).
  function groupesPourExport() {
    return calculerCommande().groupes.map(g => ({ fournisseur: g.fournisseur, lignes: g.lignes.map(l => [l.cat, l.produit].concat(l.extras, [texteQte(l)])) }));
  }

  function copierCommande(i) {
    const g = calculerCommande().groupes[Number(i)];
    if (!g) return;
    // Colonnes en plus entre crochets, séparées par « · » : « - Heineken [REF123 · 33cl] : 24 »
    const texte = "Bon de commande · " + g.fournisseur + "\n" + g.lignes.map(l => {
      const plus = l.extras.filter(Boolean).join(" · ");
      return "- " + l.produit + (plus ? " [" + plus + "]" : "") + " : " + texteQte(l);
    }).join("\n");
    (navigator.clipboard ? navigator.clipboard.writeText(texte) : Promise.reject()).then(() => App.toast("Copié 📋"), () => {
      const z = document.createElement("textarea");
      z.value = texte; document.body.appendChild(z); z.select(); document.execCommand("copy"); z.remove(); App.toast("Copié 📋");
    });
  }

  async function exporterCommande(format, bouton) {
    const groupes = groupesPourExport();
    if (!groupes.length) return;
    bouton.disabled = true;
    S.cmd.sortie = `<div class="b-info">⏳ Création du document (quelques secondes)…</div>`;
    const z = $b("#b-cmd-sortie"); if (z) z.innerHTML = S.cmd.sortie;
    const res = await appel("exportCommande", { format, entetes: ["Catégorie", "Produit"].concat(colonnesChoisies(), ["Quantité"]), groupes, resume: resumeFiltres() });
    bouton.disabled = false;
    S.cmd.sortie = res.ok
      ? `<b>${esc(res.nom)}</b><div class="ligne">${res.pdf ? `<a class="bouton" href="${App.urlSure(res.pdf)}" target="_blank" rel="noopener">📄 PDF à imprimer</a>` : ""}
          <a class="bouton gris" href="${App.urlSure(res.doc || res.sheet)}" target="_blank" rel="noopener">${res.sheet ? "📊 Ouvrir le Google Sheet" : "✏️ Google Doc"}</a></div>`
      : `<div class="b-info">⚠️ ${esc(res.message || "Échec")}</div>`;
    const z2 = $b("#b-cmd-sortie"); if (z2) z2.innerHTML = S.cmd.sortie;
  }

  function basculer(liste, valeur) {
    const i = liste.indexOf(valeur);
    if (i === -1) liste.push(valeur); else liste.splice(i, 1);
  }

  // ---------- Todo ----------

  function htmlTodo() {
    if (S.secours) return indispoSecours();
    return `<form class="b-ajout b-ajout-todo" id="b-form-todo"><input name="texte" placeholder="Nouvelle tâche…" maxlength="300" required><button class="bouton" type="submit">Ajouter</button></form>
      <div id="b-liste" class="b-liste">${htmlListeTodo()}</div>`;
  }

  function htmlListeTodo() {
    if (!S.todos) return `<div class="vide">Chargement…</div>`;
    const ligne = t => `<div class="b-prod ${t.fait ? "fait" : ""}"><button class="l-coche" data-b-todo="${esc(t.id)}" aria-label="Cocher">${t.fait ? "✓" : ""}</button>
      <div class="b-nom"><b>${esc(t.texte)}</b><small>${esc(t.par || "")}${t.fait && t.faitPar ? " · fait par " + esc(t.faitPar) : ""}</small></div>
      <button class="b-icone" data-b-todo-suppr="${esc(t.id)}" aria-label="Supprimer">🗑️</button></div>`;
    const ouverts = S.todos.filter(t => !t.fait).sort((a, b) => String(a.creeLe).localeCompare(String(b.creeLe)));
    const faits = S.todos.filter(t => t.fait).sort((a, b) => String(b.faitLe).localeCompare(String(a.faitLe)));
    return (ouverts.map(ligne).join("") || `<div class="vide">Rien à faire 🎉</div>`) +
      (faits.length ? `<details class="finis"><summary>Terminées (${faits.length})</summary>${faits.slice(0, 40).map(ligne).join("")}</details>` : "");
  }

  function ajouterTodo(f) {
    const texte = f.texte.value.trim();
    if (!texte) return;
    Donnees.ajouter("todos", { texte, fait: false, par: App.moi().nom, creeLe: maintenant() }).catch(err => App.toast("Refusé : " + err.message, true));
    f.texte.value = "";
  }

  function cocherTodo(id) {
    const t = (S.todos || []).find(x => x.id === id);
    if (!t) return;
    Donnees.mettreAJour("todos/" + id, t.fait ? { fait: false, faitLe: null, faitPar: null } : { fait: true, faitLe: maintenant(), faitPar: App.moi().nom })
      .catch(err => App.toast("Refusé : " + err.message, true));
  }

  // ---------- Comptes ----------

  async function chargerComptes() {
    dessiner();
    const res = await appel("comptesListe", {});
    if (!S.groupe || S.page !== "comptes") return;
    S.comptes = res.ok ? res : { erreur: res.message || "Chargement impossible." };
    // Ordre alphabétique (sans tenir compte des accents ni des majuscules). Le tri se fait ici une fois : l'affichage et les boutons utilisent le même ordre.
    if (res.ok && Array.isArray(res.comptes)) res.comptes.sort((a, b) => String(a.nom || "").localeCompare(String(b.nom || ""), "fr", { sensitivity: "base" }));
    dessiner();
  }

  function htmlComptes() {
    const c = S.comptes;
    if (!c) return `<div class="vide">Chargement…</div>`;
    if (c.erreur) return `<div class="vide">${esc(c.erreur)}</div>`;
    const jour = ms => ms ? new Date(ms).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }) : "jamais";
    return `<div class="b-barre"><b>${c.comptes.length} compte(s)</b><button class="bouton" data-b-compte-modifier="">➕ Nouveau compte</button></div>
      ${c.comptes.map((x, i) => `<div class="b-compte ${x.actif ? "" : "inactif"}">
        <div class="b-nom"><b>${esc(x.nom)}</b> ${x.actif ? "" : `<em class="b-hors">désactivé</em>`}
          <small>${x.roles.map(r => esc(ROLES[r] || r)).join(", ") || "aucun rôle"}${x.runner ? " · runner « " + esc(x.runner) + " »" : ""}</small>
          <small>Dernière connexion : ${jour(x.derniere)} · ${x.aCode ? "code défini" : "⚠️ pas de code"}</small></div>
        <div class="ligne"><button class="bouton gris" data-b-compte-modifier="${i}">Modifier</button><button class="bouton gris" data-b-compte-code="${i}">🔑 Nouveau code</button><button class="bouton gris" data-b-compte-deco="${i}">🚪 Déconnecter</button></div></div>`).join("")}
      <div class="b-barre"><button class="bouton rouge" data-b-compte-deco="tous">🚪 Déconnecter tout le monde</button></div>
      <div class="b-info">Synchronisé avec l'onglet « _Comptes App » du classeur. Les droits s'additionnent quand un compte a plusieurs rôles.</div>`;
  }

  function modalCompte(i) {
    const c = S.comptes;
    const x = i === "" ? { nom: "", roles: [], runner: "", actif: true } : c.comptes[Number(i)];
    ouvrirModal(`<form id="b-form-compte" data-b-ancien="${i === "" ? "" : esc(x.nom)}"><h3>${i === "" ? "Nouveau compte" : "Compte de " + esc(x.nom)}</h3>
      <label>Prénom (sert à se connecter)<input name="nom" value="${esc(x.nom)}" required></label>
      <div class="b-roles">${c.roles.map(r => `<label class="b-check"><input type="checkbox" name="role" value="${esc(r)}" ${x.roles.indexOf(r) !== -1 ? "checked" : ""}> ${esc(ROLES[r] || r)}</label>`).join("")}</div>
      <label>Téléphone WhatsApp (colonne G de _Comptes App)<input name="tel" inputmode="tel" placeholder="06 12 34 56 78" value="${esc(x.tel || "")}"></label>
      <label>Runner associé<select name="runner"><option value=""></option>${c.runners.map(r => `<option ${r === x.runner ? "selected" : ""}>${esc(r)}</option>`).join("")}</select></label>
      <label class="b-check"><input type="checkbox" name="actif" ${x.actif ? "checked" : ""}> Compte actif</label>
      <div class="ligne"><button class="bouton" type="submit">Enregistrer</button><button class="bouton gris" type="button" data-b-fermer>Annuler</button></div>
      ${i === "" ? `<div class="b-info">Après l'enregistrement, génère son code avec « Nouveau code » puis envoie-le par WhatsApp.</div>` : ""}</form>`);
  }

  async function enregistrerCompte(f) {
    const ancien = f.dataset.bAncien;
    const roles = [...f.querySelectorAll("[name=role]:checked")].map(e => e.value);
    const params = { nom: f.nom.value, tel: f.tel.value, ancienNom: ancien, roles, runner: f.runner.value, actif: f.actif.checked };
    fermerModal();
    App.toast("Enregistrement du compte…");
    const res = await appel("compteEnregistrer", params, "Compte enregistré ✓");
    if (res.ok) chargerComptes();
  }

  // Ferme les sessions d'un compte, ou de tous (sauf la tienne). Les personnes devront se reconnecter avec leur code ou un lien.
  async function deconnecterCompte(i) {
    const tous = i === "tous";
    const x = tous ? null : S.comptes.comptes[Number(i)];
    const question = tous ? "Déconnecter TOUS les comptes (sauf le tien) ? Chacun devra se reconnecter avec son code ou un lien."
      : "Déconnecter " + x.nom + " de tous ses appareils ? Il devra se reconnecter avec son code ou un lien.";
    if (!confirm(question)) return;
    const res = await appel("sessionsRevoquer", tous ? { tous: true } : { nom: x.nom });
    if (res.ok) App.toast(res.fermees + " session(s) fermée(s) ✓");
  }

  async function nouveauCode(i) {
    const x = S.comptes.comptes[Number(i)];
    if (!confirm("Générer un nouveau code pour " + x.nom + " ? L'ancien code ne marchera plus.")) return;
    const res = await appel("compteNouveauCode", { nom: x.nom });
    if (!res.ok) return;
    chargerComptes();
    ouvrirModal(`<div class="b-code-modal"><h3>Code de ${esc(res.nom)}</h3><div class="b-code">${esc(res.code)}</div>
      <div class="b-info">Ce code et le lien ne sont affichés qu'une seule fois. Envoie-les tout de suite par WhatsApp : le lien connecte en un clic (usage unique, valable ${esc(String(res.lienHeures || ""))} h), l'identifiant et le code servent si la personne est déconnectée.</div>
      <label>Numéro WhatsApp (laisse vide pour choisir le contact dans WhatsApp)<input id="b-code-tel" inputmode="tel" placeholder="06 12 34 56 78" value="${esc(res.tel || "")}"></label>
      <div class="ligne"><a class="bouton" id="b-code-lien" target="_blank" rel="noopener" data-b-code="${esc(res.code)}" data-b-nom="${esc(res.nom)}" data-b-jeton="${esc(res.lien || "")}" data-b-heures="${esc(String(res.lienHeures || ""))}">📲 Envoyer par WhatsApp</a>
      <button class="bouton gris" data-b-fermer>Fermer</button></div></div>`);
    majLienCode();
  }

  function majLienCode() {
    const a = document.getElementById("b-code-lien");
    if (!a) return;
    const appli = new URL("./", location.href).href;
    // Lien magique : le jeton est dans le fragment (#lien=), jamais envoyé à un serveur ; il sert une seule fois.
    const connexion = a.dataset.bJeton ? appli + "#lien=" + a.dataset.bJeton : appli;
    const texte = "Salut " + a.dataset.bNom + " ! Voici l'appli EAD Backstage."
      + "\n\n1) Ouvre ce lien : tu es connecté directement (il ne marche qu'une fois" + (a.dataset.bHeures ? ", valable " + a.dataset.bHeures + " h" : "") + ") :\n" + connexion
      + "\nPuis installe l'appli sur ton téléphone (« Ajouter à l'écran d'accueil »)."
      + "\n\n2) Si tu es déconnecté un jour, reconnecte-toi avec :\nIdentifiant : " + a.dataset.bNom + "\nCode : " + a.dataset.bCode
      + "\n(Appli : " + appli + ")\nNe partage rien de tout ça avec personne.";
    const lien = App.whatsapp(document.getElementById("b-code-tel").value);
    a.href = (lien || "https://wa.me/") + "?text=" + encodeURIComponent(texte);
  }

  // ---------- Événements ----------

  function clic(e) {
    const t = e.target.closest("[data-b-aller],[data-b-ouvrir],[data-b-retour],[data-b-nouvel-artiste],[data-b-jour],[data-b-cat],[data-b-qte],[data-b-editer],[data-b-suppr],[data-b-rapide],[data-b-copier],[data-b-run],[data-b-run-edit],[data-b-run-suppr],[data-b-fermer],[data-b-courses],[data-b-archives],[data-b-signales],[data-b-importer],[data-b-courses-produit],[data-b-produit-modifier],[data-b-archiver],[data-b-ajouter-signale],[data-b-tout-signale],[data-b-todo],[data-b-todo-suppr],[data-b-compte-modifier],[data-b-compte-code],[data-b-compte-deco],[data-b-immat-ajout],[data-b-immat-suppr],[data-b-cmd-four],[data-b-cmd-cat],[data-b-cmd-reset],[data-b-cmd-col],[data-b-cmd-copier],[data-b-cmd-export]");
    if (!t) return;
    const d = t.dataset;
    if ("bCmdFour" in d) { basculer(S.cmd.fournisseurs, d.bCmdFour); dessiner(); return; }
    if ("bCmdCat" in d) { basculer(S.cmd.cats, d.bCmdCat); dessiner(); return; }
    if ("bCmdReset" in d) { S.cmd = { fournisseurs: [], jour: "", cats: [], artistes: [], colonnes: S.cmd.colonnes, sortie: S.cmd.sortie }; dessiner(); return; }
    if ("bCmdCol" in d) { basculer(S.cmd.colonnes, d.bCmdCol); enregistrerColonnes(); dessiner(); return; }
    if ("bCmdCopier" in d) { copierCommande(d.bCmdCopier); return; }
    if ("bCmdExport" in d) { exporterCommande(d.bCmdExport, t); return; }
    if ("bImmatAjout" in d) {
      const z = document.getElementById("b-immat-lignes");
      z.insertAdjacentHTML("beforeend", htmlLigneImmat({ plaque: "", type: "" }));
      z.lastElementChild.querySelector("input").focus();
    } else if ("bImmatSuppr" in d) {
      const l = t.closest(".b-immat-ligne"), z = l.parentElement;
      if (z.children.length > 1) l.remove(); else l.querySelectorAll("input").forEach(i => { i.value = ""; });
      recalculerImmat();
    } else if ("bAller" in d) {
      if ("bJour" in d) { S.jourFiltre = d.bJour; }
      if ("bFiche" in d) S.fichePrevue = d.bFiche; // ouverte au démarrage de la page Artistes
      if (d.bAller === "dispatch" || d.bAller === "loges" || d.bAller === "moi" || d.bAller === "exports" || PAGES.indexOf(d.bAller) !== -1) App.aller(d.bAller);
    } else if ("bOuvrir" in d) ouvrirFiche(d.bOuvrir);
    else if ("bRetour" in d) fermerFiche();
    else if ("bNouvelArtiste" in d) ouvrirNouvelArtiste();
    else if ("bJour" in d) {
      S.jourFiltre = d.bJour;
      const g = $b("#b-gauche");
      if (g && S.page === "artistes") g.innerHTML = htmlArtistes(); else dessiner();
    }
    else if ("bCat" in d) { const z = document.getElementById("b-rider"); z.dataset.cat = d.bCat; majRider(); }
    else if ("bQte" in d) changerQte(d.bId, Number(d.bQte));
    else if ("bEditer" in d) modalProduit(d.bEditer);
    else if ("bSuppr" in d) supprimerProduit(d.bSuppr);
    else if ("bRapide" in d) { const q = document.querySelector("#b-form-ajout [name=qte]"); q.value = d.bRapide; q.focus(); }
    else if ("bCopier" in d) copierRider();
    else if ("bRunSuppr" in d) annulerRun(d.bRunSuppr);
    else if ("bRun" in d) modalRun();
    else if ("bRunEdit" in d) { const r = ((App.donnees() || {}).runs || []).find(x => x.key === d.bRunEdit); if (r) modalRun(r); }
    else if ("bFermer" in d) fermerModal();
    else if ("bCourses" in d) { S.invCourses = !S.invCourses; dessiner(); }
    else if ("bArchives" in d) { S.invArchives = !S.invArchives; dessiner(); }
    else if ("bSignales" in d) chercherSignales();
    else if ("bImporter" in d) importerInventaire();
    else if ("bCoursesProduit" in d) { const p = S.inventaire.find(x => x.id === d.bCoursesProduit); if (p) Donnees.mettreAJour("inventaire/" + p.id, { courses: !p.courses }).catch(err => App.toast("Refusé : " + err.message, true)); }
    else if ("bProduitModifier" in d) modalProduitInventaire(d.bProduitModifier);
    else if ("bArchiver" in d) { const p = S.inventaire.find(x => x.id === d.bArchiver); if (p) Donnees.mettreAJour("inventaire/" + p.id, { archive: !p.archive }).catch(err => App.toast("Refusé : " + err.message, true)); }
    else if ("bAjouterSignale" in d) ajouterSignales([S.signales[Number(d.bAjouterSignale)]]);
    else if ("bToutSignale" in d) ajouterSignales(S.signales.slice());
    else if ("bTodo" in d) cocherTodo(d.bTodo);
    else if ("bTodoSuppr" in d) { if (confirm("Supprimer cette tâche ?")) Donnees.supprimer("todos/" + d.bTodoSuppr).catch(err => App.toast("Refusé : " + err.message, true)); }
    else if ("bCompteModifier" in d) modalCompte(d.bCompteModifier);
    else if ("bCompteCode" in d) nouveauCode(d.bCompteCode);
    else if ("bCompteDeco" in d) deconnecterCompte(d.bCompteDeco);
  }

  function saisie(e) {
    const el = e.target;
    if (el.dataset && el.dataset.bService !== undefined) {
      if (e.type === "change") Donnees.mettreAJour("inventaire/" + el.dataset.bService, { fdrService: el.value }).catch(err => App.toast("Refusé : " + err.message, true));
      return;
    }
    if (el.dataset && (el.dataset.bImmatPlaque !== undefined || el.dataset.bImmatType !== undefined)) recalculerImmat();
    else if ((el.dataset && (el.dataset.bLangue !== undefined || el.dataset.bLangueAutre !== undefined)) || el.id === "b-langue-autre") recalculerLangues();
    else if (el.id === "b-recherche") {
      S.recherche = el.value;
      const z = $b("#b-liste"); if (z) z.innerHTML = htmlListeArtistes();
    } else if (el.id === "b-inv-recherche") { S.invFiltre = el.value; const z = $b("#b-liste"); if (z) { z.innerHTML = htmlListeInventaire(); majCompteurInv(); } }
    else if (el.id === "b-cmd-jour") { S.cmd.jour = el.value; dessiner(); }
    else if (el.dataset && el.dataset.bCmdArt !== undefined) { if (e.type !== "change") return; basculer(S.cmd.artistes, el.dataset.bCmdArt); dessiner(); }
    else if (el.id === "b-inv-cat") { S.invCat = el.value; const z = $b("#b-liste"); if (z) { z.innerHTML = htmlListeInventaire(); majCompteurInv(); } }
    else if (el.form && el.form.id === "b-form-ajout" && el.name === "cat") majDatalist(el.value);
    else if (el.form && el.form.id === "b-form-ajout" && el.name === "produit") {
      const idx = indexInventaire();
      const info = document.getElementById("b-ajout-info");
      if (info) info.textContent = idx && el.value.trim() && !idx[cleProduit(el.form.cat.value, el.value)] ? "Absent de l'inventaire : accepté, mais signalé." : "";
    } else if (el.id === "b-code-tel") majLienCode();
  }

  function soumettre(f) {
    if (f.id === "b-form-ajout") ajouterProduit(f);
    else if (f.id === "b-form-produit") enregistrerProduit(f);
    else if (f.id === "b-form-run") enregistrerRun(f);
    else if (f.id === "b-form-artiste") enregistrerArtiste(f);
    else if (f.id === "b-form-inv") enregistrerInventaire(f);
    else if (f.id === "b-form-todo") ajouterTodo(f);
    else if (f.id === "b-form-compte") enregistrerCompte(f);
  }

  return { pages: PAGES, rendre, fermer };
})();
window.Bureau = Bureau;
