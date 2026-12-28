/* Écran loges : arrivées/départs du jour, riders artistes (cases « préparé », ajout / modification), cuisine, contacts. */
window.Loges = (function () {
  const S = { vue: localStorage.getItem("ead_loges_vue") || "", jour: "", artiste: "", onglet: "artiste", edition: null };
  let D = null;
  let racine = null;
  let actif = false; // l'écran Loges est affiché (le conteneur #vue sert à tous les onglets)
  const LOGE = {};   // id du document artiste -> { statut, le } : « loge prête », lu en direct dans Firestore
  let LOGE_STOP = null;
  const esc = s => App.esc(s);
  const court = l => App.court(l);

  const ONGLETS_FICHE = [
    { cle: "artiste", nom: "👤 Artiste" },
    { cle: "planning", nom: "🕒 Planning" },
    { cle: "CATERING", nom: "🥪 Catering", cats: ["CATERING"] },
    { cle: "DRINK", nom: "🍹 Drinks", cats: ["DRINK"] },
    { cle: "REPAS", nom: "🍽️ Repas", cats: ["REPAS"] },
    { cle: "MATERIEL", nom: "🧰 Matériel", cats: ["MATÉRIEL", "FOURNITURE"], autres: true },
    { cle: "LOGE", nom: "🚪 Loge", cats: ["LOGE"] },
    { cle: "invitations", nom: "🎟️ Invités" },
    { cle: "HOTEL", nom: "🏨 Hôtel", cats: ["HOTEL"] }
  ];
  const SOUS_VUES = [["mouvements", "🚐 Arrivées"], ["artistes", "🎤 Artistes"], ["cuisine", "🍽️ Cuisine"], ["contacts", "📞 Contacts"]];
  const LIBELLES_ARRIVEE = { "A faire": ["Prévu", ""], "En Route": ["Runner parti le chercher", "route"], "Artiste OK": ["🚐 En route vers le festival", "voiture"], "Terminé": ["✅ Arrivé", "ok"], "Run annulé": ["Annulé", "annule"] };
  const LIBELLES_DEPART = { "A faire": ["Prévu", ""], "En Route": ["Runner en approche", "route"], "Artiste OK": ["🚐 Parti du festival", "voiture"], "Terminé": ["✅ Déposé", "ok"], "Run annulé": ["Annulé", "annule"] };
  const ALERTE_ALIMENTAIRE = /allerg|sans porc|v[ée]g[ée]|vegan|halal|casher|kasher|gluten|lactose|sans sel/i;

  // ---------- Outils ----------

  const artiste = sheet => D.artistes.find(a => a.sheet === sheet);
  const vide = t => `<div class="vide">${t}</div>`;
  const texte = t => esc(t).replace(/\n/g, "<br>");
  function jourDe(a) {
    const j = D.jours.find(x => String(a.jourShow || "").toLowerCase().indexOf(x.cle) !== -1);
    return j ? j.date : "";
  }
  function jourDuRun(r) {
    if (r.debutMs) return App.jourFestival(r.debutMs);
    const j = D.jours.find(x => x.cle === r.jour);
    return j ? j.date : "";
  }
  // "22:45 - 00:00" -> minutes depuis 06:00 (la nuit compte avec la soirée)
  function minutes(h) {
    const m = String(h || "").match(/(\d{1,2}):(\d{2})/);
    if (!m) return 9999;
    const t = Number(m[1]) * 60 + Number(m[2]);
    return t < 360 ? t + 1440 : t;
  }
  const sansHeure = h => !h || /^0?0:00( - 0?0:00)?$/.test(h);
  function produitsOnglet(a, o) {
    const connues = (D.loges && D.loges.categories) || [];
    return a.rider.filter(p => o.cats.indexOf(p.cat) !== -1 || (o.autres && connues.indexOf(p.cat) === -1));
  }
  const aPreparer = a => a.rider.filter(p => p.cat !== "HOTEL");

  function liensContact(t) {
    const liens = [];
    const vus = {};
    (String(t || "").match(/(?:\+|00)?\d[\d .\-\/]{7,}\d/g) || []).forEach(m => {
      const lien = App.whatsapp(m);
      if (!lien || vus[lien]) return;
      vus[lien] = true;
      liens.push(`<a class="l-appel wa" href="${App.urlSure(lien)}" target="_blank" rel="noopener">💬 ${esc(m.trim())}</a>`);
    });
    (String(t || "").match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) || []).forEach(m => {
      if (vus[m]) return;
      vus[m] = true;
      liens.push(`<a class="l-appel mail" href="mailto:${esc(m)}">✉️ ${esc(m)}</a>`);
    });
    return liens.length ? `<div class="l-appels">${liens.join("")}</div>` : "";
  }

  // ---------- Photos (miniatures du dossier AppSheet, gardées sur le téléphone) ----------

  const photos = {};
  const file = [];
  let enCours = 0;
  // Photos gardées en mémoire pendant la session seulement : le localStorage se remplit vite (quota).
  // On supprime les anciennes copies stockées par les versions précédentes.
  Object.keys(localStorage).filter(k => k.startsWith("ead_photo_")).forEach(k => localStorage.removeItem(k));

  function photo(id) {
    return photos[id];
  }
  function avatar(a, classe) {
    const img = photo(a.idArtiste);
    const initiales = a.nom.split(/\s+/).map(m => m[0] || "").join("").slice(0, 2);
    return `<span class="l-avatar ${classe}" data-photo="${esc(a.idArtiste)}"${img ? ` style="background-image:url('${img}')"` : ""}>${img ? "" : esc(initiales)}</span>`;
  }
  function chargerPhotos() {
    racine.querySelectorAll("[data-photo]").forEach(el => {
      const id = el.dataset.photo;
      if (photo(id) !== undefined || file.indexOf(id) !== -1) return;
      photos[id] = undefined;
      file.push(id);
    });
    suivantePhoto();
  }
  function suivantePhoto() {
    while (enCours < 3 && file.length) {
      const id = file.shift();
      enCours++;
      App.api("photo", { idArtiste: id }).then(res => {
        photos[id] = res.ok && /^data:image\/[\w+.-]+;base64,[\w+/=]+$/.test(res.image || "") ? res.image : "";
        if (photos[id]) {
          document.querySelectorAll(`[data-photo="${CSS.escape(id)}"]`).forEach(el => {
            el.style.backgroundImage = `url('${photos[id]}')`;
            el.textContent = "";
          });
        }
      }).catch(() => { delete photos[id]; }).finally(() => { enCours--; suivantePhoto(); });
    }
  }

  // ---------- Loge prête (horodatée) ----------
  // Stockée dans la fiche artiste de Firestore (statutLoge, statutLogeLe) ; seuls ces deux champs sont ouverts aux loges.

  const docId = a => String(a.idArtiste || "").trim().replace(/\//g, "-");
  const logePrete = a => !!(LOGE[docId(a)] && LOGE[docId(a)].statut === "Prête");
  function logeHeure(a) {
    const le = LOGE[docId(a)] && LOGE[docId(a)].le;
    const d = le ? new Date(le) : null;
    return d && !isNaN(d) ? App.heureCourte(d) : "";
  }
  function logeBadge(a) {
    return logePrete(a) ? `<span class="l-loge-prete">🚪 Loge prête${logeHeure(a) ? " · " + logeHeure(a) : ""}</span>` : "";
  }

  async function suivreLoges() {
    if (LOGE_STOP || App.secoursActif()) return;
    LOGE_STOP = "attente";
    try {
      const db = await App.firestoreOuvert();
      if (!db) { LOGE_STOP = null; return; }
      LOGE_STOP = Donnees.ecouter(db.collection("artistes"), snap => {
        snap.documents.forEach(x => { LOGE[x.id] = { statut: x.statutLoge || "", le: x.statutLogeLe || "" }; });
        if (actif && racine && racine.isConnected && D) rendre(racine, D);
      }, () => {});
    } catch (err) {
      LOGE_STOP = null;
    }
  }

  async function basculerLoge(sheet) {
    const a = artiste(sheet);
    if (!a || !a.idArtiste) return;
    const prete = logePrete(a);
    const champs = prete ? { statutLoge: "", statutLogeLe: "" } : { statutLoge: "Prête", statutLogeLe: new Date().toISOString() };
    try {
      if (!(await App.firestoreOuvert())) throw new Error("Firestore non connecté");
      LOGE[docId(a)] = { statut: champs.statutLoge, le: champs.statutLogeLe }; // affiché tout de suite, même hors ligne
      rendre(racine, D);
      await Donnees.mettreAJour("artistes/" + docId(a), champs);
      App.toast(prete ? "Loge repassée à « pas prête »" : "Loge prête 🚪 " + App.heureCourte(new Date()));
    } catch (err) {
      LOGE[docId(a)] = { statut: prete ? "Prête" : "", le: "" };
      rendre(racine, D);
      App.toast("Loge : " + err.message, true);
    }
  }

  function arreter() {
    if (LOGE_STOP && typeof LOGE_STOP === "function") LOGE_STOP();
    LOGE_STOP = null;
    Object.keys(LOGE).forEach(k => delete LOGE[k]);
  }

  function fermer() {
    actif = false;
    fermerEdition();
  }

  // ---------- Rendu ----------

  function rendre(conteneur, donnees) {
    racine = conteneur;
    D = donnees;
    actif = true;
    // Cuisine seule : elle ouvre directement sur les repas du jour.
    if (!S.vue) S.vue = App.aRole("loges", "president", "creation-rider", "dispatch-run", "admin") ? "artistes" : "cuisine";
    suivreLoges();
    if (S.artiste && !artiste(S.artiste)) S.artiste = "";
    if (!S.jour || !D.jours.some(j => j.date === S.jour)) S.jour = jourParDefaut();
    if (S.vue === "artistes" && S.artiste) { rendreFiche(); return; }

    let html = `<div class="l-sous">${SOUS_VUES.map(([c, n]) =>
      `<button data-l-vue="${c}" class="${S.vue === c ? "actif" : ""}">${n}</button>`).join("")}</div>`;
    if (S.vue !== "contacts") {
      html += `<div class="jours">${D.jours.map(j =>
        `<button data-l-jour="${j.date}" class="${j.date === S.jour ? "actif" : ""}">${esc(j.cle)}</button>`).join("")}</div>`;
    }
    html += S.vue === "mouvements" ? mouvementsHtml() : S.vue === "cuisine" ? cuisineHtml() : S.vue === "contacts" ? contactsHtml() : listeHtml();
    racine.innerHTML = html;
    chargerPhotos();
  }

  function jourParDefaut() {
    const aujourdhui = App.jourFestival(Date.now());
    const j = D.jours.find(x => x.date === aujourdhui) || D.jours.find(x => D.artistes.some(a => jourDe(a) === x.date)) || D.jours[0];
    return j.date;
  }

  function mouvementsHtml() {
    const fest = D.lieuFestival;
    const duJour = D.runs.filter(r => jourDuRun(r) === S.jour);
    const arrivees = duJour.filter(r => r.lieuDo === fest).sort((a, b) => (a.finMs || a.debutMs || 9e15) - (b.finMs || b.debutMs || 9e15));
    const departs = duJour.filter(r => r.lieuPu === fest).sort(App.parDebut);
    const ligne = (r, arrivee) => {
      const [libelle, classe] = (arrivee ? LIBELLES_ARRIVEE : LIBELLES_DEPART)[r.statut] || [r.statut, ""];
      const heure = arrivee ? (r.do || r.pu) : r.pu;
      const autre = arrivee ? "depuis " + court(r.lieuPu) : "vers " + court(r.lieuDo);
      const runner = r.runner && r.runner !== "TODO" ? r.runner : "runner à attribuer";
      return `<div class="mvt ${r.statut === "Terminé" ? "arrive" : ""}" data-l-artiste="${esc(r.artistes[0].sheet)}">
        <div class="h">${esc(heure || "--:--")}</div>
        <div class="qui">${esc(r.artistes.map(a => a.nom).join(" + "))}${r.pax ? ` <span class="ou">· ${esc(r.pax)} pers.</span>` : ""}</div>
        <div class="ou">${esc(autre)} · ${esc(runner)}</div>
        <span class="puce ${classe}">${esc(libelle)}</span>
      </div>`;
    };
    return `<div class="titre-section">Arrivées au festival (${arrivees.length})</div>
      ${arrivees.map(r => ligne(r, true)).join("") || vide("Aucune arrivée ce jour.")}
      <div class="titre-section">Départs du festival (${departs.length})</div>
      ${departs.map(r => ligne(r, false)).join("") || vide("Aucun départ ce jour.")}`;
  }

  function listeHtml() {
    const liste = D.artistes.filter(a => jourDe(a) === S.jour).sort((a, b) => minutes(a.show) - minutes(b.show));
    if (!liste.length) return vide("Aucun artiste ce jour.");
    return `<div class="l-liste">${liste.map(a => {
      const items = aPreparer(a);
      const faits = items.filter(p => p.fait).length;
      const alerte = ALERTE_ALIMENTAIRE.test(a.autres + " " + a.comLoges);
      return `<button class="l-artiste" data-l-artiste="${esc(a.sheet)}">
        ${avatar(a, "petit")}
        <span class="l-a-texte"><b>${esc(a.nom)}${alerte ? ` <span class="l-alerte" title="Régime / allergie">⚠️</span>` : ""}</b>
          <small>${esc([a.stage, a.loge && "Loge " + a.loge, a.show && "Show " + a.show].filter(Boolean).join(" · "))}</small>
          ${logeBadge(a) ? `<small>${logeBadge(a)}</small>` : ""}
          ${items.length ? `<span class="l-barre"><i style="width:${Math.round(100 * faits / items.length)}%"></i></span>
          <small>${faits}/${items.length} prêts</small>` : `<small>Pas de rider</small>`}</span>
      </button>`;
    }).join("")}</div>`;
  }

  function rendreFiche() {
    const a = artiste(S.artiste);
    const j = D.jours.find(x => x.date === jourDe(a));
    const compte = o => o.cats ? produitsOnglet(a, o).length : o.cle === "invitations" ? a.invitations.length : 0;
    racine.innerHTML = `
      <div class="l-tete">
        <button class="l-retour" data-l-retour aria-label="Retour">‹</button>
        ${avatar(a, "grand")}
        <div><h2>${esc(a.nom)}</h2>
          <div class="info">${esc([j ? j.court : a.jourShow, a.stage].filter(Boolean).join(" · "))}${a.loge ? ` · <b>Loge ${esc(a.loge)}</b>` : ""}</div>
          ${logeBadge(a) ? `<div class="info">${logeBadge(a)}</div>` : ""}</div>
      </div>
      <div class="l-onglets">${ONGLETS_FICHE.map(o => {
        const n = compte(o);
        return `<button data-l-onglet="${o.cle}" class="${S.onglet === o.cle ? "actif" : ""}">${o.nom}${n ? ` <span class="n">${n}</span>` : ""}</button>`;
      }).join("")}</div>
      <div class="l-contenu">${contenuOnglet(a)}</div>`;
    chargerPhotos();
  }

  function contenuOnglet(a) {
    const o = ONGLETS_FICHE.find(x => x.cle === S.onglet) || ONGLETS_FICHE[0];
    if (o.cle === "artiste") return ongletArtiste(a);
    if (o.cle === "planning") return ongletPlanning(a);
    if (o.cle === "invitations") return ongletInvitations(a);
    return ongletProduits(a, o);
  }

  const bloc = (titre, contenu, classe) => contenu ? `<div class="bloc l-bloc ${classe || ""}"><div class="l-bloc-titre">${titre}</div>${contenu}</div>` : "";
  const kv = (k, v) => `<div class="l-kv"><span>${esc(k)}</span><b>${v}</b></div>`;

  function ongletArtiste(a) {
    const contact = [a.tel, a.infosContact].filter(Boolean).join("\n");
    const infos = [["Langue", a.langue], ["Hôtel", court(a.hotel)], ["Véhicule run", a.vehicule], ["Commentaire runs", a.comRuns]]
      .filter(x => x[1]).map(([k, v]) => kv(k, texte(v))).join("");
    return bloc("🎪 Commentaire loges", texte(a.comLoges), "important") +
      bloc("⚠️ Autres infos", texte(a.autres), ALERTE_ALIMENTAIRE.test(a.autres) ? "important" : "") +
      bloc("📞 Contact", contact ? `<div>${texte(contact)}</div>${liensContact(contact)}` : "") +
      bloc("ℹ️ Infos", infos) ||
      vide("Pas d'infos dans la fiche.");
  }

  function ongletPlanning(a) {
    const etapes = [["Get-in festival", a.getIn], ["Installation on stage", a.installation], ["Arrivée backstage", a.backstage],
      ["Soundcheck", a.soundcheck], ["Show", a.show]]
      .filter(([nom, h]) => h && (nom === "Show" || !sansHeure(h)))
      .sort((x, y) => minutes(x[1]) - minutes(y[1]));
    const runs = D.runs.filter(r => r.artistes.some(x => x.sheet === a.sheet)).sort(App.parDebut);
    const libelle = r => {
      const versFest = r.lieuDo === D.lieuFestival;
      return ((versFest ? LIBELLES_ARRIVEE : LIBELLES_DEPART)[r.statut] || [r.statut, ""]);
    };
    return bloc("🕒 Horaires", etapes.map(([nom, h]) => kv(nom, esc(h))).join("") || `<div class="info">Pas d'horaires dans la fiche.</div>`) +
      bloc("🚐 Runs", runs.map(r => {
        const [lib, classe] = libelle(r);
        const runner = r.runner && r.runner !== "TODO" ? r.runner : "à attribuer";
        return `<div class="l-run"><b>${esc(r.jour ? r.jour.slice(0, 3) : "")} ${esc(r.pu || "--:--")}</b>
          <span>${esc(court(r.lieuPu))} → ${esc(court(r.lieuDo))}${r.pax ? " · " + esc(r.pax) + " p." : ""} · ${esc(runner)}</span>
          <span class="puce ${classe}">${esc(lib)}</span></div>`;
      }).join("") || `<div class="info">Aucun run.</div>`) +
      `<button class="bouton gris l-ajout" data-texte-runs="${esc(a.sheet)}">✉️ Texte des runs à envoyer à l'artiste</button>`;
  }

  function ongletInvitations(a) {
    if (!a.invitations.length) return vide("Aucune invitation.");
    const types = [];
    a.invitations.forEach(i => { if (types.indexOf(i.type) === -1) types.push(i.type); });
    return types.map(t => {
      const liste = a.invitations.filter(i => i.type === t);
      return `<div class="titre-section">${esc(t || "Sans type")} (${liste.length})</div>` + liste.map(i =>
        `<div class="l-inv"><b>${esc([i.prenom, i.nom].filter(Boolean).join(" "))}</b>${i.com ? `<small>${esc(i.com)}</small>` : ""}</div>`).join("");
    }).join("");
  }

  function ongletProduits(a, o) {
    const liste = produitsOnglet(a, o);
    const faits = liste.filter(p => p.fait).length;
    let html = "";
    if (o.cle === "LOGE" && a.loge) html += `<div class="bloc l-grosse-info">Loge <b>${esc(a.loge)}</b></div>`;
    if (o.cle === "LOGE") {
      const prete = logePrete(a);
      html += `<div class="bloc l-loge ${prete ? "prete" : ""}">${prete ? logeBadge(a) : `<span class="l-loge-attente">Loge pas encore prête</span>`}
        ${App.aRole("loges", "admin", "president", "creation-rider") ? `<button class="bouton ${prete ? "gris" : ""}" data-l-loge="${esc(a.sheet)}">${prete ? "↩️ Remettre « pas prête »" : "✅ Loge prête"}</button>` : ""}</div>`;
    }
    if (liste.length) html += `<div class="l-compte">${faits}/${liste.length} prêts</div>`;
    html += liste.map(p => ligneProduit(a, p, o.cats.length > 1)).join("") || vide("Rien de demandé.");
    html += `<button class="bouton gris l-ajout" data-l-ajout="${esc(o.cats[0])}">+ Ajouter</button>`;
    if (o.cle === "HOTEL") html += hotelHtml(a);
    return html;
  }

  function ligneProduit(a, p, montrerCat) {
    return `<div class="l-prod ${p.fait ? "fait" : ""}">
      <button class="l-coche" data-l-cocher="${p.ligne}" data-sheet="${esc(a.sheet)}" aria-label="Préparé">${p.fait ? "✓" : ""}</button>
      <div class="l-desc" data-l-editer="${p.ligne}" data-sheet="${esc(a.sheet)}"><b>${esc(p.produit)}</b>${p.heure ? `<small>🕒 ${esc(p.heure)}</small>` : ""}${p.com ? `<small>${esc(p.com)}</small>` : ""}${montrerCat ? `<small class="cat">${esc(p.cat)}</small>` : ""}</div>
      <div class="l-qte" data-l-editer="${p.ligne}" data-sheet="${esc(a.sheet)}">${p.qte ? "×" + esc(p.qte) : ""}</div>
    </div>`;
  }

  function hotelHtml(a) {
    if (!a.hotel) return "";
    const champs = ((D.loges && D.loges.hotels) || {})[a.hotel];
    const adresse = (D.adresses || {})[a.hotel];
    let html = "";
    (champs || []).forEach(([k, v]) => {
      let val = texte(v);
      if (/t[ée]l[ée]phone|^tel/i.test(k)) val = esc(v) + liensContact(v);
      else if (/adresse/i.test(k)) val = `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v)}" target="_blank" rel="noopener">${esc(v)}</a>`;
      else if (/e-?mail/i.test(k)) val = `<a href="mailto:${esc(v)}">${esc(v)}</a>`;
      html += kv(k, val);
    });
    if (!champs) {
      html += adresse ? kv("Adresse", `<a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(adresse)}" target="_blank" rel="noopener">${esc(adresse)}</a>`) : "";
      html += `<div class="info">Pas d'infos pour cet hôtel dans « Infos Hotels ».</div>`;
    }
    return bloc("🏨 " + esc(court(a.hotel)), html);
  }

  // Jour d'une ligne REPAS : sa colonne jour si elle est remplie, sinon le jour du show.
  function jourRepas(a, p) {
    const j = p.jour && D.jours.find(x => String(p.jour).toLowerCase().indexOf(x.cle) !== -1);
    return j ? j.date : jourDe(a);
  }
  const repasDuJour = a => a.rider.filter(p => p.cat === "REPAS" && jourRepas(a, p) === S.jour);

  // Tous les commentaires de l'artiste, en entier et sans filtre : une allergie peut être écrite n'importe où.
  // Le rouge sert seulement à attirer l'œil quand un mot-clé alimentaire est reconnu ; rien n'est caché sinon.
  function commentairesCuisine(a) {
    const champs = [["Commentaire loges", a.comLoges], ["Autres infos", a.autres], ["Commentaire runs", a.comRuns]].filter(x => x[1]);
    const lignes = a.rider.filter(p => p.cat !== "REPAS" && p.com).map(p => `${p.cat} · ${p.produit} : ${p.com}`);
    if (lignes.length) champs.push(["Commentaires du rider (hors repas)", lignes.join("\n")]);
    return champs.map(([titre, v]) => `<div class="l-regime ${ALERTE_ALIMENTAIRE.test(v) ? "" : "calme"}"><small>${esc(titre)}</small>${texte(v)}</div>`).join("");
  }

  function cuisineHtml() {
    const artistes = D.artistes.filter(a => repasDuJour(a).length)
      .sort((a, b) => minutes(a.backstage || a.show) - minutes(b.backstage || b.show));
    if (!artistes.length) return vide("Aucun repas demandé ce jour.");
    const totaux = {};
    artistes.forEach(a => repasDuJour(a).forEach(p => {
      const t = totaux[p.produit] = totaux[p.produit] || { q: 0, prets: 0, qui: [] };
      const q = Number(String(p.qte).replace(",", ".")) || 0;
      t.q += q;
      if (p.fait) t.prets += q;
      t.qui.push(a.nom + (q ? " " + q : ""));
    }));
    const total = Object.keys(totaux).sort().map(k => {
      const t = totaux[k];
      return `<div class="l-kv"><span>${esc(k)}<small>${esc(t.qui.join(", "))}</small></span>
        <b>${t.q}${t.prets ? ` <small class="${t.prets >= t.q ? "ok" : ""}">${t.prets} prêts</small>` : ""}</b></div>`;
    }).join("");
    const parArtiste = artistes.map(a => {
      const repas = repasDuJour(a);
      const quand = [a.backstage && !sansHeure(a.backstage) && "Arrivée backstage " + a.backstage, a.show && "Show " + a.show].filter(Boolean).join(" · ");
      return `<div class="bloc l-bloc"><div class="l-bloc-titre" data-l-artiste="${esc(a.sheet)}">${esc(a.nom)} <small>${esc(quand)}</small></div>
        ${commentairesCuisine(a)}
        ${repas.map(p => ligneProduit(a, p, false)).join("")}</div>`;
    }).join("");
    return `<div class="titre-section">Total du jour</div><div class="bloc l-bloc">${total}</div>
      <div class="titre-section">Par artiste</div>${parArtiste}`;
  }

  function contactsHtml() {
    const crew = (D.loges && D.loges.crew) || [];
    if (!crew.length) return vide("Aucun contact : relie le classeur BASE DE DONNÉES (menu 🚐 Dispatch du Google Sheet).");
    const equipes = [];
    crew.forEach(c => { if (equipes.indexOf(c.equipe) === -1) equipes.push(c.equipe); });
    return equipes.map(e => `<div class="titre-section">${esc(e || "Autres")}</div>` + crew.filter(c => c.equipe === e).map(c =>
      `<div class="l-contact"><span><b>${esc(c.nom)}</b><small>${esc(c.poste)}</small></span>${c.tel ? liensContact(c.tel) : ""}</div>`).join("")).join("");
  }

  // ---------- Écritures ----------

  async function cocher(sheet, ligne) {
    const a = artiste(sheet);
    const p = a && a.rider.find(x => x.ligne === ligne);
    if (!p) return;
    // Un envoi à la fois par case : un second appui pendant l'envoi est ignoré (sinon la case clignote et deux écritures se croisent).
    const cle = sheet + "#" + ligne;
    if (cochesEnCours[cle]) return;
    cochesEnCours[cle] = true;
    p.fait = !p.fait;
    rendre(racine, D);
    try {
      await App.ecrire("cocherProduit", { sheet, ligne, etag: p.etag, fait: p.fait });
    } finally {
      delete cochesEnCours[cle];
    }
  }
  const cochesEnCours = {};

  function ouvrirEdition(sheet, ligne, cat) {
    const a = artiste(sheet);
    const p = ligne ? a.rider.find(x => x.ligne === ligne) : null;
    S.edition = { sheet, ligne: p ? p.ligne : null, etag: p ? p.etag : "" };
    const cats = (D.loges && D.loges.categories) || [];
    const choisie = p ? p.cat : cat;
    let m = document.getElementById("l-modal");
    if (!m) {
      m = document.createElement("div");
      m.id = "l-modal";
      document.body.appendChild(m);
    }
    m.innerHTML = `<form class="l-form" id="l-form" autocomplete="off">
      <h3>${p ? "Modifier" : "Ajouter"} · ${esc(a.nom)}</h3>
      <label>Catégorie<select name="cat">${cats.map(c => `<option ${c === choisie ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></label>
      <label>Produit<input name="produit" list="l-produits" required value="${esc(p ? p.produit : "")}"></label>
      <datalist id="l-produits"></datalist>
      <div class="info" id="l-hors-liste"></div>
      <div class="l-deux">
        <label>Quantité<input name="qte" inputmode="decimal" value="${esc(p ? p.qte : "")}"></label>
        <label>Commentaire<input name="com" value="${esc(p ? p.com : "")}"></label>
      </div>
      <div class="ligne">
        <button class="bouton" type="submit">Enregistrer</button>
        <button class="bouton gris" type="button" data-l-fermer>Annuler</button>
        ${p ? `<button class="bouton rouge" type="button" data-l-supprimer>Supprimer</button>` : ""}
      </div>
    </form>`;
    m.style.display = "flex";
    const f = m.querySelector("form");
    const liste = () => ((D.loges && D.loges.produits) || {})[f.cat.value] || [];
    const horsListe = () => {
      const v = f.produit.value.trim().toUpperCase();
      document.getElementById("l-hors-liste").textContent = v && liste().length && !liste().some(x => x.toUpperCase() === v)
        ? "Produit hors liste : il n'aura ni fournisseur ni prix dans le bon de commande." : "";
    };
    const majListe = () => {
      document.getElementById("l-produits").innerHTML = liste().map(x => `<option value="${esc(x)}">`).join("");
      horsListe();
    };
    f.cat.onchange = majListe;
    f.produit.oninput = horsListe;
    f.onsubmit = enregistrer;
    m.onclick = e => {
      if (e.target === m || e.target.closest("[data-l-fermer]")) fermerEdition();
      else if (e.target.closest("[data-l-supprimer]")) supprimer(p);
    };
    majListe();
    if (!p) f.produit.focus();
  }

  function fermerEdition() {
    const m = document.getElementById("l-modal");
    if (m) m.style.display = "none";
    S.edition = null;
  }

  async function enregistrer(e) {
    e.preventDefault();
    const f = e.target;
    const ed = S.edition;
    const champs = { cat: f.cat.value, produit: f.produit.value.trim(), qte: f.qte.value.trim(), com: f.com.value.trim() };
    if (!champs.produit || !ed) return;
    f.querySelector("[type=submit]").disabled = true;
    const res = await App.ecrire("enregistrerProduit", { sheet: ed.sheet, ligne: ed.ligne, etag: ed.etag, champs }, ed.ligne ? "Modifié ✓" : "Ajouté ✓");
    if (res.ok || res.conflit) fermerEdition();
    else f.querySelector("[type=submit]").disabled = false;
  }

  async function supprimer(p) {
    const ed = S.edition;
    if (!ed || !p || !confirm("Supprimer « " + p.produit + " » du rider ?")) return;
    fermerEdition();
    await App.ecrire("supprimerProduit", { sheet: ed.sheet, ligne: ed.ligne, etag: ed.etag }, "Supprimé");
  }

  // ---------- Clics ----------

  document.addEventListener("click", e => {
    if (!racine || !racine.contains(e.target) || !D) return;
    const t = sel => e.target.closest(sel);
    let el;
    if ((el = t("[data-l-loge]"))) { basculerLoge(el.dataset.lLoge); return; }
    if ((el = t("[data-l-cocher]"))) { cocher(el.dataset.sheet, Number(el.dataset.lCocher)); return; }
    if ((el = t("[data-l-editer]"))) { ouvrirEdition(el.dataset.sheet, Number(el.dataset.lEditer)); return; }
    if ((el = t("[data-l-ajout]"))) { ouvrirEdition(S.artiste, null, el.dataset.lAjout); return; }
    if ((el = t("[data-l-onglet]"))) { S.onglet = el.dataset.lOnglet; rendreFiche(); return; }
    if (t("[data-l-retour]")) { S.artiste = ""; rendre(racine, D); window.scrollTo(0, 0); return; }
    if ((el = t("[data-l-artiste]"))) {
      S.vue = "artistes";
      S.artiste = el.dataset.lArtiste;
      S.onglet = "artiste";
      rendre(racine, D);
      window.scrollTo(0, 0);
      return;
    }
    if ((el = t("[data-l-vue]"))) {
      S.vue = el.dataset.lVue;
      localStorage.setItem("ead_loges_vue", S.vue);
      rendre(racine, D);
      return;
    }
    if ((el = t("[data-l-jour]"))) { S.jour = el.dataset.lJour; rendre(racine, D); }
  });

  return { rendre, fermer, arreter };
})();
