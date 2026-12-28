/* Carte des runners (Leaflet + OpenStreetMap) : position des runners en service, lieux fixes, run en cours, liste. */
window.Carte = (function () {
  // Leaflet est dans l'appli (vendor/leaflet/, gardé par le service worker) : la carte se monte sans réseau.
  // Les fonds de carte déjà vus sont gardés par le service worker (sw.js, cache « ead-tuiles »).
  const LEAFLET = "vendor/leaflet/";
  const CLE_CACHE = "ead_carte_cache"; // dernière réponse de l'API carte : la liste s'affiche tout de suite, avant le réseau
  const VIEILLE_MIN = 10;
  let chargement = null;
  let racine = null;
  let carte = null;
  let calques = null;
  let donnees = null;
  let minuteur = null;
  let cadre = false;
  const marqueurs = {};
  const esc = s => App.esc(s);
  const court = l => App.court(l);

  function chargerLeaflet() {
    if (window.L) return Promise.resolve();
    if (chargement) return chargement;
    chargement = new Promise((ok, ko) => {
      const css = document.createElement("link");
      Object.assign(css, { rel: "stylesheet", href: LEAFLET + "leaflet.css" });
      document.head.appendChild(css);
      const js = document.createElement("script");
      Object.assign(js, { src: LEAFLET + "leaflet.js", onload: ok,
        onerror: () => { chargement = null; ko(new Error("Carte indisponible (fichiers Leaflet introuvables)")); } });
      document.head.appendChild(js);
    });
    return chargement;
  }

  function depuis(t, maintenant) {
    const min = Math.round((maintenant - t) / 60000);
    if (min < 1) return "à l'instant";
    if (min < 60) return "il y a " + min + " min";
    return "il y a " + Math.floor(min / 60) + " h " + String(min % 60).padStart(2, "0");
  }
  const initiales = nom => String(nom).slice(0, 2).toUpperCase();

  function etatRunner(r) {
    if (!r.service) return { texte: "Hors service", classe: "hors" };
    if (r.pause) return { texte: "☕ En pause", classe: "pause" };
    if (r.run && !r.run.prochain) {
      const texte = r.run.statut === "Artiste OK"
        ? "🚐 Avec " + r.run.artistes + " → " + court(r.run.lieuDo)
        : "🚗 Va chercher " + r.run.artistes + " à " + court(r.run.lieuPu);
      return { texte, classe: "run" };
    }
    return { texte: "🟢 Libre" + (r.run ? " · prochain " + r.run.pu + " " + r.run.artistes : ""), classe: "libre" };
  }

  // ---------- Rendu ----------

  function rendre(conteneur) {
    racine = conteneur;
    if (!document.getElementById("c-carte")) {
      if (carte) { carte.remove(); carte = null; }
      Object.keys(marqueurs).forEach(k => delete marqueurs[k]);
      cadre = false;
      // La liste des runners (avec WhatsApp) passe avant la carte : elle est utile même si les fonds de carte tardent.
      racine.innerHTML = `<div class="titre-section">Runners</div><div id="c-liste"></div>
        <div id="c-carte" class="c-carte"><div class="vide">Chargement de la carte…</div></div>`;
      if (!donnees) {
        try { donnees = JSON.parse(localStorage.getItem(CLE_CACHE) || "null"); } catch (e) { donnees = null; }
        if (donnees) donnees.maintenant = Date.now(); // l'âge des positions se calcule depuis maintenant, pas depuis l'enregistrement
      }
      if (donnees) dessinerListe();
    }
    else if (minuteur) {
      // Carte déjà affichée et minuteur en route (rafraîchissement des données de l'appli) : pas de nouvel appel ni de nouveau minuteur.
      return;
    }
    chargerLeaflet().then(monter).then(actualiser).catch(err => {
      const zone = document.getElementById("c-carte");
      if (zone) zone.innerHTML = `<div class="vide">${esc(err.message)}</div>`;
      actualiser();
    });
    clearInterval(minuteur);
    minuteur = setInterval(() => {
      if (document.visibilityState === "visible" && document.getElementById("c-carte")) actualiser();
      else if (!document.getElementById("c-carte")) fermer();
    }, ((donnees && donnees.carteSecondes) || 30) * 1000);
  }

  function monter() {
    if (carte || !document.getElementById("c-carte")) return;
    const el = document.getElementById("c-carte");
    el.innerHTML = "";
    carte = L.map(el, { zoomControl: true, attributionControl: true }).setView([47.08, -1.45], 10);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(carte);
    calques = { lieux: L.layerGroup().addTo(carte), runners: L.layerGroup().addTo(carte) };
  }

  async function actualiser() {
    let res;
    try {
      res = await App.api("carte");
    } catch (err) {
      // Hors ligne : on dessine ce qu'on a gardé (la carte reste utilisable avec les fonds déjà vus).
      if (donnees && carte && window.L) dessinerCarte();
      return;
    }
    if (!res.ok) { App.toast(res.message, true); return; }
    donnees = res;
    try { localStorage.setItem(CLE_CACHE, JSON.stringify(res)); } catch (e) { /* stockage plein : pas de cache */ }
    if (carte && window.L) dessinerCarte();
    dessinerListe();
  }

  function dessinerCarte() {
    calques.lieux.clearLayers();
    donnees.lieux.forEach(l => {
      const icone = (l.nom.match(/^\P{L}+/u) || ["📍"])[0].trim() || "📍";
      L.marker([l.lat, l.lng], {
        icon: L.divIcon({ className: "c-lieu", html: `<span>${esc(icone)}</span>`, iconSize: [26, 26], iconAnchor: [13, 13] }),
        title: l.nom, zIndexOffset: -100
      }).bindPopup(`<b>${esc(court(l.nom))}</b>`).addTo(calques.lieux);
    });

    const vus = {};
    donnees.runners.filter(r => r.pos).forEach(r => {
      vus[r.nom] = true;
      const vieux = (donnees.maintenant - r.pos.t) / 60000 > VIEILLE_MIN;
      const e = etatRunner(r);
      const html = `<span class="c-pastille ${vieux ? "vieux" : ""} ${e.classe}" style="background:${esc(r.couleur)}">${esc(initiales(r.nom))}</span>`;
      const popup = `<b>${esc(r.nom)}</b><br>${esc(e.texte)}<br><small>Position ${esc(depuis(r.pos.t, donnees.maintenant))}` +
        (r.pos.precision ? ` · ±${r.pos.precision} m` : "") + `</small>` + (App.whatsapp(r.tel) ? `<br><a href="${App.urlSure(App.whatsapp(r.tel))}" target="_blank" rel="noopener">💬 WhatsApp</a>` : "");
      const icone = L.divIcon({ className: "c-runner", html, iconSize: [34, 34], iconAnchor: [17, 17] });
      if (marqueurs[r.nom]) {
        marqueurs[r.nom].setLatLng([r.pos.lat, r.pos.lng]).setIcon(icone).setPopupContent(popup);
      } else {
        marqueurs[r.nom] = L.marker([r.pos.lat, r.pos.lng], { icon: icone, zIndexOffset: 1000 }).bindPopup(popup).addTo(calques.runners);
      }
    });
    Object.keys(marqueurs).forEach(nom => {
      if (!vus[nom]) { calques.runners.removeLayer(marqueurs[nom]); delete marqueurs[nom]; }
    });

    if (!cadre) {
      const points = donnees.runners.filter(r => r.pos).map(r => [r.pos.lat, r.pos.lng]).concat(donnees.lieux.map(l => [l.lat, l.lng]));
      if (points.length) carte.fitBounds(points, { padding: [30, 30], maxZoom: 13 });
      cadre = true;
    }
  }

  function dessinerListe() {
    const liste = document.getElementById("c-liste");
    if (!liste) return;
    const ordre = r => (!r.service ? 3 : r.pause ? 2 : r.run && !r.run.prochain ? 0 : 1);
    const runners = donnees.runners.slice().sort((a, b) => ordre(a) - ordre(b) || a.nom.localeCompare(b.nom));
    liste.innerHTML = runners.map(r => {
      const e = etatRunner(r);
      const quand = r.pos ? depuis(r.pos.t, donnees.maintenant) : r.service ? "position pas encore reçue" : "";
      const vieux = r.pos && (donnees.maintenant - r.pos.t) / 60000 > VIEILLE_MIN;
      return `<div class="c-ligne ${e.classe}" ${r.pos ? `data-c-runner="${esc(r.nom)}"` : ""}>
        <span class="c-pastille petite" style="background:${esc(r.couleur)}">${esc(initiales(r.nom))}</span>
        <span class="c-texte"><b>${esc(r.nom)}</b><small>${esc(e.texte)}</small>
          ${quand ? `<small class="${vieux ? "vieux" : ""}">📍 ${esc(quand)}</small>` : ""}</span>
        ${App.whatsapp(r.tel) ? `<a class="l-appel wa" href="${App.urlSure(App.whatsapp(r.tel))}" target="_blank" rel="noopener" title="WhatsApp">💬</a>` : ""}
      </div>`;
    }).join("") || `<div class="vide">Aucun runner dans _Runners.</div>`;
  }

  function fermer() {
    clearInterval(minuteur);
    minuteur = null;
  }

  document.addEventListener("click", e => {
    const ligne = e.target.closest("[data-c-runner]");
    if (!ligne || e.target.closest("a") || !carte) return;
    const m = marqueurs[ligne.dataset.cRunner];
    if (m) {
      document.getElementById("c-carte").scrollIntoView({ block: "center" });
      carte.setView(m.getLatLng(), 14, { animate: false });
      m.openPopup();
    }
  });

  return { rendre, fermer };
})();
