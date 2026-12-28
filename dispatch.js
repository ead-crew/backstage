/* Écran Dispatch : une carte par run, zones Arrivées / Départs par artiste, choix du runner, panneau d'édition.
   Même fonctionnement que Dispatch_Index.html (Apps Script), mais les écritures passent par App.ecrire. */
window.Dispatch = (() => {
  const S = { jour: "", recherche: "", todo: false, alerte: false, edition: null, menu: null, rendreApres: false };
  let D = null;
  let vue = null;
  const esc = s => App.esc(s);
  const court = l => App.court(l);
  const minutes = h => { const m = String(h || "").match(/(\d{1,2})[:hH](\d{2})/); return m ? (+m[1]) * 60 + (+m[2]) : null; };
  const hhmm = m => { m = ((m % 1440) + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, "0") + ":" + String(m % 60).padStart(2, "0"); };
  const runner = nom => (D.runners || []).find(r => r.nom === nom);
  const estVide = nom => !nom || nom === "TODO";
  const el = id => document.getElementById(id);

  // Vol ou train : numéro écrit dans le commentaire du run (« Vol AF1234 », « Train 6201 »), la structure des fiches ne change pas.
  // Même règle que Exports_Fdr.gs (FDR_RE_TRANSPORT).
  const RE_TRANSPORT = /\b(vol|flight|train)\s*[:#]?\s*((?:[A-Z]{2}|[A-Z]\d|\d[A-Z])\s?\d{1,4}|\d{3,5})\b/i;
  function transportDe(commentaire) {
    const m = String(commentaire || "").match(RE_TRANSPORT);
    if (!m) return null;
    const vol = /^(vol|flight)$/i.test(m[1]);
    const num = m[2].replace(/\s+/g, "").toUpperCase();
    return { vol, num, texte: m[0],
      url: vol ? "https://www.flightaware.com/live/flight/" + encodeURIComponent(num) : "https://www.google.com/search?q=" + encodeURIComponent("train " + num + " SNCF retard") };
  }
  // Remplace (ou retire) le numéro dans le commentaire ; le reste du commentaire est conservé.
  function commentaireAvecTransport(commentaire, type, num) {
    const reste = String(commentaire || "").replace(RE_TRANSPORT, "").replace(/^[\s\-–·,;:]+|[\s\-–·,;:]+$/g, "");
    const n = String(num || "").trim();
    if (!type || !n) return reste;
    return (type === "vol" ? "Vol " : "Train ") + n + (reste ? " – " + reste : "");
  }
  // Vraie date d'un run (jour du pick-up) : « ven 23/07 ».
  function dateRun(jour) {
    const j = (D.jours || []).find(x => x.cle === jour);
    if (!j) return jour ? String(jour).slice(0, 3) : "";
    const p = String(j.date || "").split("-");
    return j.cle.slice(0, 3) + (p.length === 3 ? " " + p[2] + "/" + p[1] : "");
  }

  function trajet(de, vers) {
    if (!de || !vers) return D.trajetDefaut;
    if (de === vers) return 0;
    const t = D.trajets || {};
    return (t[de] && t[de][vers]) || (t[vers] && t[vers][de]) || D.trajetDefaut;
  }

  // ---------- Montage et rendu ----------

  function rendre(conteneur, donnees, presence) {
    D = donnees;
    if (vue !== conteneur || !el("d-liste")) monter(conteneur);
    el("d-presence").innerHTML = presence.map(u => `<span>${esc(u)}</span>`).join("");
    if (S.menu) { S.rendreApres = true; return; }
    rendreAttention();
    rendreListe();
    verifierEdition();
  }

  // ---------- Panneau « À traiter » : ce qui demande une action du dispatch maintenant (tous jours confondus) ----------

  const A_TRAITER_URGENT_MS = 3 * 3600000;   // run sans runner : urgent dans les 3 h qui viennent (ou déjà passé)
  const A_TRAITER_RETARD_MS = 10 * 60000;    // « pas parti » : 10 min après l'heure de pick-up sans statut En Route
  const A_TRAITER_MAX = 8;

  function aTraiter() {
    const maintenant = Date.now();
    const items = [];
    (D.runs || []).forEach(r => {
      if (r.statut === "Run annulé" || r.statut === "Terminé") return;
      const dm = r.debutMs;
      if (dm === null || dm === undefined) return; // horaires incomplets : déjà signalés par les alertes de la carte
      const base = { key: r.key, dm, qui: r.artistes.map(a => a.nom).join(" + "),
        quand: (r.jour ? dateRun(r.jour) + " " : "") + (r.pu || "--:--"), trajet: court(r.lieuPu) + " → " + court(r.lieuDo) };
      const ecart = dm - maintenant;
      if (estVide(r.runner) && ecart < A_TRAITER_URGENT_MS && ecart > -6 * 3600000) {
        items.push(Object.assign({ niveau: ecart < 0 ? 0 : 1, icone: "🚨", attribuer: true,
          texte: ecart < 0 ? "Sans runner, pick-up déjà passé" : "Sans runner, pick-up " + (dans(dm) || "bientôt") }, base));
      } else if (!estVide(r.runner) && (r.statut || "A faire") === "A faire" && -ecart > A_TRAITER_RETARD_MS && -ecart < 6 * 3600000) {
        items.push(Object.assign({ niveau: 0, icone: "⏰", texte: r.runner + " pas parti : pick-up " + dans(dm) }, base));
      }
      const alertes = (r.alertes || []).filter(a => !a.startsWith("Runner à attribuer"));
      if (alertes.length && ecart > -3600000 && ecart < 12 * 3600000) {
        items.push(Object.assign({ niveau: 2, icone: "⚠️", texte: alertes[0] + (alertes.length > 1 ? " (+" + (alertes.length - 1) + ")" : "") }, base));
      }
      const transp = transportDe(r.commentaire);
      if (transp && ecart > -3600000 && ecart < 4 * 3600000) {
        items.push(Object.assign({ niveau: 3, icone: transp.vol ? "✈️" : "🚆", lien: transp,
          texte: (transp.vol ? "Vol " : "Train ") + transp.num + " : vérifier le retard avant le départ" }, base));
      }
    });
    return items.sort((a, b) => a.niveau - b.niveau || a.dm - b.dm);
  }

  function rendreAttention() {
    const zone = el("d-attention");
    if (!zone) return;
    const items = aTraiter();
    if (!items.length) { zone.innerHTML = `<div class="at-vide">✅ Rien à traiter pour l'instant.</div>`; return; }
    const lignes = items.slice(0, A_TRAITER_MAX).map(i => `<div class="at-ligne n${i.niveau}" data-at="${esc(i.key)}">
        <span class="at-ico">${i.icone}</span>
        <span class="at-txt"><b>${esc(i.qui)}</b> · ${esc(i.quand)}<br><small>${esc(i.texte)} · ${esc(i.trajet)}</small></span>
        ${i.attribuer ? `<button class="pill vide" data-runner="${esc(i.key)}">Attribuer ▾</button>` : ""}
        ${i.lien ? `<a class="pill" href="${App.urlSure(i.lien.url)}" target="_blank" rel="noopener">Vérifier ↗</a>` : ""}
      </div>`).join("");
    zone.innerHTML = `<div class="at-titre">🚨 À traiter · ${items.length}</div>${lignes}` +
      (items.length > A_TRAITER_MAX ? `<div class="at-vide">+ ${items.length - A_TRAITER_MAX} autre(s) moins urgent(s)</div>` : "");
  }

  // ---------- Impression du planning (repli papier) : tout le festival ou le jour choisi, construit depuis les données déjà chargées ----------

  function imprimerPlanning() {
    const runs = (D.runs || []).slice().sort((a, b) => (a.debutMs || 9e15) - (b.debutMs || 9e15) || String(a.pu).localeCompare(String(b.pu)));
    const jours = (S.jour ? D.jours.filter(j => j.cle === S.jour) : D.jours);
    const quand = new Date().toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", hourCycle: "h23" });
    const sections = jours.map(j => {
      const duJour = runs.filter(r => r.jour === j.cle);
      if (!duJour.length) return "";
      return `<section class="imp-jour"><h2>${esc(dateRun(j.cle))}</h2><table>
        <thead><tr><th>Heure</th><th>Artiste(s)</th><th>De → Vers</th><th>Pers.</th><th>Runner</th><th>Statut</th><th>Notes</th><th>✔</th></tr></thead>
        <tbody>${duJour.map(r => `<tr class="${r.statut === "Run annulé" ? "annule" : ""}">
          <td><b>${esc(r.pu || "--:--")}</b>${r.do ? `<br><small>→ ${esc(r.do)}</small>` : ""}</td>
          <td>${esc(r.artistes.map(a => a.nom).join(" + "))}</td>
          <td>${esc(court(r.lieuPu) || "?")}<br>→ ${esc(court(r.lieuDo) || "?")}</td>
          <td>${esc(r.pax || "")}</td>
          <td>${esc(estVide(r.runner) ? "À ATTRIBUER" : r.runner)}</td>
          <td>${esc(r.statut === "Run annulé" ? "ANNULÉ" : r.statut && r.statut !== "A faire" ? r.statut : "")}</td>
          <td>${esc(r.commentaire || "")}</td><td class="case">☐</td></tr>`).join("")}</tbody></table></section>`;
    }).join("");
    const equipe = (D.runners || []).filter(x => x.type !== "A attribuer" && x.tel)
      .map(x => `<tr><td>${esc(x.nom)}</td><td>${esc(x.tel)}</td><td>${esc([x.modele, x.plaque].filter(Boolean).join(" · "))}</td><td>${x.places ? esc(x.places) + " pl." : ""}</td></tr>`).join("");
    let page = el("impression");
    if (!page) { page = document.createElement("div"); page.id = "impression"; document.body.appendChild(page); }
    page.innerHTML = `<h1>EAD Backstage · Planning des runs${S.jour ? " · " + esc(S.jour) : ""}</h1>
      <p class="imp-meta">Imprimé le ${esc(quand)} : repli papier, à refaire si le planning change.</p>
      ${sections || "<p>Aucun run.</p>"}
      ${equipe ? `<section class="imp-jour"><h2>Runners</h2><table><thead><tr><th>Nom</th><th>Téléphone</th><th>Véhicule</th><th>Places</th></tr></thead><tbody>${equipe}</tbody></table></section>` : ""}`;
    document.body.classList.add("impression-en-cours");
    const fin = () => { document.body.classList.remove("impression-en-cours"); page.remove(); window.removeEventListener("afterprint", fin); };
    window.addEventListener("afterprint", fin);
    window.print();
  }

  function monter(conteneur) {
    vue = conteneur;
    const jours = [{ cle: "", court: "Tous" }].concat(D.jours);
    vue.innerHTML = `
      <div class="d-outils">
        <div class="jours" id="d-jours">${jours.map(j => `<button data-d-jour="${j.cle}" class="${j.cle === S.jour ? "actif" : ""}">${esc(j.court)}</button>`).join("")}</div>
        <input id="d-recherche" type="search" placeholder="Artiste ou runner…" value="${esc(S.recherche)}">
        <label><input type="checkbox" id="d-todo" ${S.todo ? "checked" : ""}> À attribuer</label>
        <label><input type="checkbox" id="d-alerte" ${S.alerte ? "checked" : ""}> Alertes</label>
        <button class="bouton" id="d-nouveau">+ Run</button>
        <button class="bouton gris" id="d-imprimer" title="Planning papier du jour choisi (ou de tout le festival)">🖨️ Planning</button>
        <div class="presence" id="d-presence"></div>
      </div>
      <div id="d-attention" class="d-attention"></div>
      <div id="d-liste"></div>`;
    el("d-imprimer").addEventListener("click", imprimerPlanning);
    el("d-recherche").addEventListener("input", e => { S.recherche = e.target.value; rendreListe(); });
    el("d-todo").addEventListener("change", e => { S.todo = e.target.checked; rendreListe(); });
    el("d-alerte").addEventListener("change", e => { S.alerte = e.target.checked; rendreListe(); });
    el("d-nouveau").addEventListener("click", () => nouveauRun("", "ARR"));
    vue.onclick = clicVue;
    // Runs dont le statut vient du GPS du runner : mention « 🤖 auto » (lecture ciblée des seuls runs concernés).
    if (window.Terrain) Terrain.suivreAuto(() => { if (vue && !S.menu) rendreListe(); });
    if (!el("d-panneau")) {
      const p = document.createElement("aside");
      p.id = "d-panneau";
      p.className = "panneau";
      p.hidden = true;
      document.body.appendChild(p);
    }
  }

  function runVisible(r) {
    if (S.jour && r.jour !== S.jour) return false;
    if (S.todo && !estVide(r.runner)) return false;
    if (S.alerte && !r.alertes.some(a => !a.startsWith("Runner à attribuer"))) return false;
    return true;
  }

  // Mêmes colonnes que _Dashboard Runs : une colonne Arrivées, une colonne Départs (selon le sens du run).
  const COLONNES_RUNS = [
    { cle: "ARR", zone: "arr", titre: "Arrivées", sens: "Arrivée" },
    { cle: "DEP", zone: "dep", titre: "Départs", sens: "Départ" }
  ];
  const colonneDuRun = r => (r.zone === "arr" ? "ARR" : "DEP");

  function jourSuivant(jour) {
    const i = D.jours.findIndex(j => String(jour).toLowerCase().includes(j.cle));
    return i !== -1 && D.jours[i + 1] ? D.jours[i + 1].cle : "";
  }

  // Vraies dates des départs (jour du pick-up de chaque run) ; sans run de départ, le lendemain du show comme avant.
  function datesDeparts(runs, jourShow) {
    const jours = [];
    (runs || []).forEach(r => { if (r.jour && jours.indexOf(r.jour) === -1) jours.push(r.jour); });
    return jours.length ? jours.map(dateRun).join("\n") : jourSuivant(jourShow);
  }

  function rendreListe() {
    const q = S.recherche.toLowerCase();
    const parFiche = {};
    D.runs.forEach(r => r.artistes.forEach(a => (parFiche[a.sheet] = parFiche[a.sheet] || []).push(r)));
    const filtreActif = S.todo || S.alerte;
    let jourCourant = null;
    const lignes = [];
    const compact = [];

    D.artistes.forEach(a => {
      const tous = (parFiche[a.sheet] || []).slice().sort((x, y) => (x.debutMs || 9e15) - (y.debutMs || 9e15) || String(x.pu).localeCompare(String(y.pu)));
      const duJour = !S.jour || String(a.jourShow).toLowerCase().includes(S.jour) || tous.some(r => r.jour === S.jour);
      const correspond = !q || a.nom.toLowerCase().includes(q) || tous.some(r => String(r.runner).toLowerCase().includes(q));
      if (!duJour || !correspond || (filtreActif && !tous.some(runVisible))) return;

      if (a.jourShow !== jourCourant) {
        jourCourant = a.jourShow;
        lignes.push(`<tr class="separateur"><td class="col-artiste">${esc(a.jourShow || "Jour ?")}</td><td colspan="13"></td></tr>`);
        compact.push(`<div class="d-jour">${esc(a.jourShow || "Jour ?")}</div>`);
      }
      // Vue téléphone : un bloc par artiste, runs dans l'ordre chronologique, sans défilement horizontal.
      compact.push(`<section class="d-art">
        <header><b>${esc(a.nom)}</b><small>${esc([a.stage, a.show && "show " + a.show].filter(Boolean).join(" · "))}</small>
          <div class="d-btns"><button data-recap-fdr="${esc(a.sheet)}" title="Récap FDR">📄 FDR</button>
            <button data-texte-runs="${esc(a.sheet)}" title="Texte des runs">✉️ runs</button>
            <button data-ajout="${esc(a.sheet)}" data-colonne="ARR">+ Arr.</button><button data-ajout="${esc(a.sheet)}" data-colonne="DEP">+ Dép.</button></div></header>
        ${a.hotel ? `<div class="d-info">🏨 ${esc(court(a.hotel))}</div>` : ""}
        ${a.comRuns ? `<div class="d-info">💬 ${esc(a.comRuns)}</div>` : ""}
        ${tous.length ? tous.map(r => carte(r, a.sheet)).join("") : `<div class="d-info">Aucun run.</div>`}
      </section>`);
      const parColonne = {};
      tous.forEach(r => (parColonne[colonneDuRun(r)] = parColonne[colonneDuRun(r)] || []).push(r));
      const celluleRuns = col => `<td class="col-runs ${col.zone}">${(parColonne[col.cle] || []).map(r => carte(r, a.sheet)).join("")}
        <button class="ajout" data-ajout="${esc(a.sheet)}" data-colonne="${col.cle}" title="Nouveau run : ${esc(col.titre)}">+</button></td>`;
      const texte = (t, classe) => `<td class="col-texte ${classe || ""}">${esc(t)}</td>`;

      lignes.push(`<tr>
        <td class="col-artiste"><b>${esc(a.nom)}</b>
          <button class="texte-runs" data-texte-runs="${esc(a.sheet)}" title="Texte des runs à envoyer à l'artiste">✉️ runs</button>
          <button class="texte-runs" data-recap-fdr="${esc(a.sheet)}" title="Récap FDR bilingue de l'artiste">📄 FDR</button></td>
        ${texte(a.stage)}${texte(a.jourShow, "arr")}${texte(court(a.hotel))}
        ${COLONNES_RUNS.filter(c => c.zone === "arr").map(celluleRuns).join("")}
        ${texte(datesDeparts(parColonne.DEP, a.jourShow), "dep")}
        ${COLONNES_RUNS.filter(c => c.zone === "dep").map(celluleRuns).join("")}
        ${texte(a.contact, "large")}${texte(a.show)}${texte(a.soundcheck)}${texte(a.getIn)}
        ${texte(a.comRuns, "large")}${texte(a.comLoges, "large")}${texte(a.comAutres, "large")}
      </tr>`);
    });

    el("d-liste").innerHTML = lignes.length ? `
      <div class="d-compact">${compact.join("")}</div>
      <div class="d-tableau"><table>
        <thead>
          <tr class="groupes">
            <th class="col-artiste" rowspan="2">Artistes</th><th rowspan="2">Stage</th>
            <th colspan="3" class="arr">ARRIVÉE</th><th colspan="2" class="dep">DÉPART</th>
            <th colspan="7">INFOS</th>
          </tr>
          <tr>
            <th class="arr">Jour</th><th>Logement</th><th class="arr">Runs</th>
            <th class="dep">Jour</th><th class="dep">Runs</th>
            <th>Contact</th><th>Show</th><th>Soundcheck</th><th>Get in</th><th>Comm. runs</th><th>Comm. loges</th><th>Comm. autres</th>
          </tr>
        </thead>
        <tbody>${lignes.join("")}</tbody>
      </table></div>` : `<div class="vide">Aucun artiste pour ce filtre.</div>`;
  }

  function carte(r, sheet) {
    const info = runner(r.runner);
    const vide = estVide(r.runner);
    const alertes = r.alertes.filter(a => !a.startsWith("Runner à attribuer"));
    const autres = r.artistes.filter(a => a.sheet !== sheet).map(a => a.nom);
    const enAlerte = alertes.length && r.statut !== "Run annulé";
    const estompe = (S.todo || S.alerte || S.jour) && !runVisible(r);
    const classes = ["carte", r.statut === "Run annulé" && "annule", r.statut === "Terminé" && "termine", enAlerte && "alerte", estompe && "estompe"];
    const bord = !enAlerte && !vide && info ? info.couleur : "";
    const statut = r.statut && r.statut !== "A faire" ? " · " + r.statut + (window.Terrain && Terrain.estAuto(r.key) ? " 🤖 auto" : "") : "";
    const transp = transportDe(r.commentaire);
    return `<div class="${classes.filter(Boolean).join(" ")}" data-key="${esc(r.key)}" style="${bord ? "border-left-color:" + esc(bord) : ""}">
      <div class="l heure">${esc(r.jour ? dateRun(r.jour) + " " : "")}${esc(r.pu || "--:--")}${r.do ? ` <small>→ ${esc(r.do)}</small>` : ""}</div>
      <div class="l">${esc(court(r.lieuPu) || "?")}</div>
      <div class="l">${esc(court(r.lieuDo) || "?")}</div>
      <div class="l pax">${r.pax ? esc(r.pax) + "p" : "? p"}${esc(statut)}</div>
      <button class="pill ${vide ? "vide" : ""}" data-runner="${esc(r.key)}" style="${!vide && info ? "background:" + esc(info.couleur) : "background:#57606a"}">
        ${vide ? "À attribuer" : esc(r.runner)} ▾</button>
      ${transp ? `<div class="l transport"><a href="${App.urlSure(transp.url)}" target="_blank" rel="noopener" title="Vérifier les retards">${transp.vol ? "✈️" : "🚆"} ${esc(transp.num)}</a></div>` : ""}
      ${autres.length ? `<div class="lien">🔗 avec ${esc(autres.join(", "))}</div>` : ""}
      ${alertes.length ? `<div class="msg">⚠ ${esc(alertes[0])}${alertes.length > 1 ? " (+" + (alertes.length - 1) + ")" : ""}</div>` : ""}
      ${r.suggestion && vide ? `<div class="lien" style="color:#1a7f37">💡 ${esc(r.suggestion)}</div>` : ""}
    </div>`;
  }

  // ---------- Choix du runner ----------

  function choixRunners(r) {
    const parNom = {};
    (r.dispos || []).forEach((d, i) => (parNom[d.nom] = Object.assign({ ordre: i }, d)));
    return D.runners
      .filter(x => x.type !== "A attribuer")
      .map(x => Object.assign({ couleur: x.couleur }, parNom[x.nom] || { nom: x.nom, etat: "", texte: r.debutMs ? "" : "horaires incomplets", ordre: 99 }))
      .sort((a, b) => a.ordre - b.ordre);
  }

  function ouvrirMenu(bouton, r) {
    fermerMenu();
    const m = document.createElement("div");
    m.className = "menu";
    m.innerHTML = choixRunners(r).map(d => `<div class="${d.etat}" data-choix="${esc(d.nom)}">
        <i class="pastille" style="background:${esc(d.couleur)}"></i><b>${esc(d.nom)}</b><span>${esc(d.texte)}</span></div>`).join("") +
      `<div data-choix=""><i class="pastille" style="background:#fff1b8"></i><b>À attribuer</b><span>retirer le runner</span></div>`;
    document.body.appendChild(m);
    const rect = bouton.getBoundingClientRect();
    m.style.left = Math.max(4, Math.min(rect.left, window.innerWidth - m.offsetWidth - 4)) + "px";
    m.style.top = Math.max(4, Math.min(rect.bottom + 4, window.innerHeight - m.offsetHeight - 8)) + "px";
    m.addEventListener("click", e => {
      e.stopPropagation();
      const item = e.target.closest("[data-choix]");
      if (!item) return;
      const nom = item.dataset.choix;
      fermerMenu();
      if (nom !== r.runner && !(estVide(nom) && estVide(r.runner))) attribuer(r, nom);
    });
    S.menu = m;
    setTimeout(() => document.addEventListener("click", fermerMenuDehors), 0);
  }

  function fermerMenuDehors(e) {
    if (S.menu && !S.menu.contains(e.target)) fermerMenu();
  }

  function fermerMenu() {
    document.removeEventListener("click", fermerMenuDehors);
    if (!S.menu) return;
    S.menu.remove();
    S.menu = null;
    if (S.rendreApres) { S.rendreApres = false; rendreAttention(); rendreListe(); verifierEdition(); }
  }

  function champsDe(r) {
    return { sens: r.sens, jour: r.jour, pu: r.pu, do: r.do, lieuPu: r.lieuPu, lieuDo: r.lieuDo,
      pax: r.pax, statut: r.statut, runner: estVide(r.runner) ? "" : r.runner, commentaire: r.commentaire };
  }

  // Un run ne part qu'une fois à la fois : un deuxième choix pendant l'envoi est ignoré.
  const attributionsEnCours = new Set();

  function attribuer(r, nom) {
    if (attributionsEnCours.has(r.key)) return;
    attributionsEnCours.add(r.key);
    const champs = Object.assign(champsDe(r), { runner: nom });
    r.runner = nom || "TODO";
    rendreAttention();
    rendreListe();
    App.ecrire("enregistrerRun", { key: r.key, etag: r.etag, artistes: r.artistes, champs }, nom ? nom + " attribué" : "Runner retiré")
      .finally(() => attributionsEnCours.delete(r.key));
  }

  // ---------- Panneau d'édition ----------

  function optionsLieux(valeur) {
    const lieux = D.lieux.slice();
    if (valeur && lieux.indexOf(valeur) === -1) lieux.unshift(valeur);
    return `<option value=""></option>` + lieux.map(l => `<option ${l === valeur ? "selected" : ""}>${esc(l)}</option>`).join("");
  }

  function ouvrirEdition(r, nouveau) {
    S.edition = { r, nouveau, modifie: false, etagOrigine: r.etag };
    const p = el("d-panneau");
    const artistesHtml = nouveau
      ? `<label>Artiste<select id="eSheet"><option value="" ${r.sheet ? "" : "selected"}>— Choisir un artiste —</option>${D.artistes.map(a => `<option value="${esc(a.sheet)}" ${a.sheet === r.sheet ? "selected" : ""}>${esc(a.nom)}</option>`).join("")}</select></label>`
      : `<div style="font-size:13px">${r.artistes.map(a => "<b>" + esc(a.nom) + "</b>").join(" + ")} <span style="color:#656d76">· ${esc(r.key)}</span></div>`;
    const runnersHtml = `<option value="">À attribuer</option>` + choixRunners(r).map(d =>
      `<option value="${esc(d.nom)}" ${d.nom === r.runner ? "selected" : ""}>${esc(d.nom)}${d.texte ? " · " + esc(d.texte) : ""}</option>`).join("");
    const libres = D.artistes.filter(a => !(r.artistes || []).some(x => x.sheet === a.sheet));
    const transp = transportDe(r.commentaire);

    p.innerHTML = `
      <h3>${nouveau ? "Nouveau run" : "Modifier le run"}</h3>
      ${artistesHtml}
      <div id="eBandeau"></div>
      ${r.alertes && r.alertes.length ? `<div class="alertes">${r.alertes.map(esc).join("<br>")}</div>` : ""}
      <div class="deux">
        <label>Sens<select id="eSens">${D.sens.map(s => `<option ${s === r.sens ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></label>
        <label>Jour du pick-up<select id="eJour"><option value="">auto</option>${D.jours.map(j => `<option value="${j.cle}" ${j.cle === r.jour ? "selected" : ""}>${esc(j.cle)}</option>`).join("")}</select></label>
      </div>
      <div class="deux">
        <label>Pick-up<input id="ePu" data-h24 type="text" inputmode="numeric" maxlength="5" placeholder="HH:MM" pattern="([01][0-9]|2[0-3]):[0-5][0-9]" value="${esc(r.pu)}"></label>
        <label>Drop-off<input id="eDo" data-h24 type="text" inputmode="numeric" maxlength="5" placeholder="HH:MM" pattern="([01][0-9]|2[0-3]):[0-5][0-9]" value="${esc(r.do)}"></label>
      </div>
      <label>Lieu pick-up<select id="eLieuPu">${optionsLieux(r.lieuPu)}</select></label>
      <label>Lieu drop-off<select id="eLieuDo">${optionsLieux(r.lieuDo)}</select></label>
      <div class="deux">
        <label>Personnes<input id="ePax" type="text" placeholder="ex. 2 ou 2+1" value="${esc(r.pax || "")}"></label>
        <label>Statut<select id="eStatut">${D.statuts.map(s => `<option ${s === r.statut ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></label>
      </div>
      <label>Runner<select id="eRunner">${runnersHtml}</select></label>
      <div class="deux">
        <label>Vol / train<select id="eTransType"><option value="">—</option><option value="vol" ${transp && transp.vol ? "selected" : ""}>✈️ Vol</option><option value="train" ${transp && !transp.vol ? "selected" : ""}>🚆 Train</option></select></label>
        <label>Numéro<input id="eTransNum" type="text" maxlength="8" placeholder="AF1234 ou 6201" value="${esc(transp ? transp.num : "")}"></label>
      </div>
      <div class="info" id="eTransLien">${transp ? `<a href="${App.urlSure(transp.url)}" target="_blank" rel="noopener">Vérifier les retards ↗</a>` : "Le numéro est ajouté au début du commentaire."}</div>
      <div class="info">Retard annoncé : décale le pick-up (et le drop-off s'il est saisi), puis Enregistrer prévient le runner.
        <span class="ligne"><button type="button" class="bouton gris" data-decaler="15">+15 min</button><button type="button" class="bouton gris" data-decaler="30">+30 min</button><button type="button" class="bouton gris" data-decaler="60">+1 h</button></span></div>
      <label>Commentaire<textarea id="eCom" rows="3">${esc(transp ? commentaireAvecTransport(r.commentaire, "", "") : r.commentaire)}</textarea></label>
      <div class="actions">
        <button class="bouton" id="eOk">Enregistrer</button>
        <button class="bouton gris" id="eAnnuler">Fermer</button>
      </div>
      ${nouveau ? "" : `<div class="partage">
        <div><b>Même voiture qu'un autre artiste ?</b><br><span style="color:#656d76">Le run est copié dans sa fiche et les deux restent liés (un seul runner).</span></div>
        <div class="ligne"><select id="eLier"><option value=""></option>${libres.map(a => `<option value="${esc(a.sheet)}">${esc(a.nom)}</option>`).join("")}</select>
        <button class="bouton gris" id="eLierOk">🔗 Lier</button></div>
      </div>`}`;
    p.hidden = false;
    p.querySelectorAll("input,select,textarea").forEach(x => x.addEventListener("input", () => { S.edition.modifie = true; estimerDo(); }));
    p.querySelectorAll("[data-decaler]").forEach(b => b.addEventListener("click", () => decalerHoraire(+b.dataset.decaler)));
    el("eOk").onclick = enregistrerEdition;
    el("eAnnuler").onclick = fermerEdition;
    if (!nouveau) el("eLierOk").onclick = lierArtiste;
    estimerDo();
  }

  // Retard d'un vol ou d'un train : décale les horaires du formulaire ; rien n'est envoyé avant « Enregistrer ».
  function decalerHoraire(delta) {
    const pu = minutes(el("ePu").value);
    if (pu === null) { App.toast("Renseigne d'abord l'heure de pick-up.", true); return; }
    const doM = minutes(el("eDo").value);
    el("ePu").value = hhmm(pu + delta);
    if (doM !== null) el("eDo").value = hhmm(doM + delta);
    if (pu + delta >= 1440) {
      const suivant = el("eJour").value ? jourSuivant(el("eJour").value) : (S.edition && S.edition.r.jour ? jourSuivant(S.edition.r.jour) : "");
      if (suivant) el("eJour").value = suivant;
      else App.toast("Le pick-up passe minuit : vérifie le jour du pick-up.", true);
    }
    S.edition.modifie = true;
    estimerDo();
  }

  function estimerDo() {
    const pu = minutes(el("ePu").value);
    const est = pu === null ? "" : hhmm(pu + trajet(el("eLieuPu").value, el("eLieuDo").value));
    el("eDo").title = est ? "Vide = estimation automatique " + est : "";
    if (!el("eDo").value && est) el("eDo").placeholder = est;
  }

  function lireEdition() {
    return { sens: el("eSens").value, jour: el("eJour").value, pu: el("ePu").value, do: el("eDo").value,
      lieuPu: el("eLieuPu").value, lieuDo: el("eLieuDo").value, pax: el("ePax").value, statut: el("eStatut").value,
      runner: el("eRunner").value, commentaire: commentaireAvecTransport(el("eCom").value, el("eTransType").value, el("eTransNum").value) };
  }

  async function enregistrerEdition() {
    const ed = S.edition;
    const champs = lireEdition();
    if (ed.nouveau && !el("eSheet").value) { App.toast("Choisis un artiste avant d'enregistrer.", true); return; }
    el("eOk").disabled = true;
    const res = ed.nouveau
      ? await App.ecrire("ajouterRun", { sheet: el("eSheet").value, champs }, "Run ajouté dans la fiche")
      : await App.ecrire("enregistrerRun", { key: ed.r.key, etag: ed.etagOrigine, artistes: ed.r.artistes, champs }, "Enregistré dans la fiche");
    if (res.ok) fermerEdition();
    else if (el("eOk")) el("eOk").disabled = false;
  }

  async function lierArtiste() {
    const cible = el("eLier").value;
    if (!cible) return;
    if (S.edition.modifie && !confirm("Les modifications non enregistrées ne seront pas copiées. Lier quand même ?")) return;
    const r = S.edition.r;
    const res = await App.ecrire("lierArtiste", { key: r.key, etag: S.edition.etagOrigine, artistes: r.artistes, sheetCible: cible, jour: r.jour }, "Run lié");
    if (res.ok) fermerEdition();
  }

  function fermerEdition() {
    S.edition = null;
    const p = el("d-panneau");
    if (p) p.hidden = true;
  }

  function verifierEdition() {
    const ed = S.edition;
    if (!ed || ed.nouveau) return;
    const actuel = D.runs.find(x => x.key === ed.r.key);
    const bandeau = el("eBandeau");
    if (!bandeau) return;
    if (!actuel) { bandeau.innerHTML = `<div class="bandeau">Ce run n'existe plus dans la fiche.</div>`; return; }
    if (actuel.etag === ed.etagOrigine) return;
    if (!ed.modifie) { ouvrirEdition(actuel, false); return; }
    bandeau.innerHTML = `<div class="bandeau">Modifié par quelqu'un d'autre pendant ton édition. <a href="#" id="eRecharger">Voir les nouvelles valeurs</a></div>`;
    el("eRecharger").onclick = e => { e.preventDefault(); ouvrirEdition(actuel, false); };
  }

  // Le « + » d'une colonne pré-remplit le sens et l'hôtel de l'artiste (arrivée : vers l'hôtel, départ : depuis l'hôtel).
  // Sans artiste choisi (« + Run » global), aucun artiste n'est préselectionné : l'utilisateur doit le choisir.
  function nouveauRun(sheet, colonne) {
    const a = sheet ? D.artistes.find(x => x.sheet === sheet) : null;
    const depart = colonne === "DEP";
    ouvrirEdition({ sheet: a ? a.sheet : "", artistes: [], sens: depart ? "Départ" : "Arrivée", jour: "", pu: "", do: "",
      lieuPu: "", lieuDo: "", pax: "", statut: D.statuts[0], runner: "", commentaire: "", alertes: [], dispos: [] }, true);
    // L'hôtel de l'artiste se pré-remplit une fois l'artiste choisi (départ : depuis l'hôtel, arrivée : vers l'hôtel).
    const majHotel = () => {
      const choisi = D.artistes.find(x => x.sheet === el("eSheet").value);
      el(depart ? "eLieuPu" : "eLieuDo").value = choisi && D.lieux.indexOf(choisi.hotel) !== -1 ? choisi.hotel : "";
      estimerDo();
    };
    el("eSheet").addEventListener("change", majHotel);
    if (a) majHotel();
  }

  // ---------- Clics ----------

  function clicVue(e) {
    if (e.target.closest("a[href]")) return; // lien vol / train : ne pas ouvrir le panneau
    const jour = e.target.closest("[data-d-jour]");
    if (jour) {
      S.jour = jour.dataset.dJour;
      document.querySelectorAll("[data-d-jour]").forEach(b => b.classList.toggle("actif", b.dataset.dJour === S.jour));
      rendreListe();
      return;
    }
    const pill = e.target.closest("[data-runner]");
    if (pill) {
      e.stopPropagation();
      const r = D.runs.find(x => x.key === pill.dataset.runner);
      if (r) ouvrirMenu(pill, r);
      return;
    }
    const ajout = e.target.closest("[data-ajout]");
    if (ajout) { nouveauRun(ajout.dataset.ajout, ajout.dataset.colonne); return; }
    const at = e.target.closest("[data-at]");
    if (at) { const r = D.runs.find(x => x.key === at.dataset.at); if (r) ouvrirEdition(r, false); return; }
    const c = e.target.closest(".carte");
    if (c) { const r = D.runs.find(x => x.key === c.dataset.key); if (r) ouvrirEdition(r, false); }
  }

  document.addEventListener("keydown", e => { if (e.key === "Escape") { fermerMenu(); fermerEdition(); } });

  function fermer() {
    if (window.Terrain) Terrain.arreterAuto();
    fermerMenu();
    fermerEdition();
    vue = null;
  }

  return { rendre, fermer, transportDe, commentaireAvecTransport };
})();
