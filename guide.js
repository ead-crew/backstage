/* Guide de démarrage : installer l'appli sur l'écran d'accueil, autoriser les notifications et la localisation.
   Affiché une fois après la connexion (sauf si tout est déjà en ordre), puis rouvrable depuis l'onglet Moi.
   S'adapte à l'appareil (iPhone/iPad, Android) et au navigateur ; les étapes déjà faites sont détectées et sautées.
   Les illustrations sont des schémas SVG dessinés ici (aucun fichier image à fournir). */
const Guide = (() => {
  const CLE_VU = "ead_guide_vu";
  const CLE_GEO = "ead_guide_geo";
  const BLEU = "#2f6fed";
  let invite = null;   // évènement « beforeinstallprompt » (Chrome Android) : permet d'installer en un seul appui
  let boite = null;    // élément du guide quand il est ouvert
  let S = null;        // état : vue (-1 = accueil, sinon index d'étape), etats, installeDemandee, enCours

  window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); invite = e; if (boite) rafraichir(); });
  window.addEventListener("appinstalled", () => { invite = null; if (S) S.installeDemandee = true; if (boite) rafraichir(); });

  // ---------- Appareil ----------

  function plateforme() {
    const ua = navigator.userAgent;
    const ipadOS = navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1;
    if (/iphone|ipad|ipod/i.test(ua) || ipadOS) {
      return { os: "ios", nav: /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(ua) ? "autre" : "safari", appareil: /ipad/i.test(ua) || ipadOS ? "iPad" : "iPhone" };
    }
    if (/android/i.test(ua)) {
      const nav = /SamsungBrowser/i.test(ua) ? "samsung" : /Firefox/i.test(ua) ? "firefox" : /EdgA|OPR\//.test(ua) ? "autre" : "chrome";
      return { os: "android", nav, appareil: "Android" };
    }
    return { os: "autre", nav: "autre", appareil: "ordinateur" };
  }
  function nomNavigateur(p) {
    if (p.os === "ios") return p.nav === "safari" ? "Safari" : "un autre navigateur que Safari";
    return { chrome: "Chrome", samsung: "Samsung Internet", firefox: "Firefox", autre: "navigateur" }[p.nav];
  }

  // ---------- État de chaque réglage : ok | todo | bloque | verrou (après l'installation) | indispo (rien à faire) ----------

  async function etatGeo() {
    if (!("geolocation" in navigator)) return "indispo";
    try {
      const r = await navigator.permissions.query({ name: "geolocation" });
      if (r.state === "granted") return "ok";
      if (r.state === "denied") return "bloque";
      return "todo";
    } catch (e) { /* API non disponible : on se fie au dernier essai réussi */ }
    return localStorage.getItem(CLE_GEO) === "ok" ? "ok" : "todo";
  }
  function etatNotif(p, installee) {
    if (!CFG.FIREBASE || !CFG.FIREBASE.apiKey) return "indispo";
    if (p.os === "ios" && !installee) return "verrou";
    if (!("Notification" in window) || !("serviceWorker" in navigator)) return "indispo";
    if (Notification.permission === "denied") return "bloque";
    return Notification.permission === "granted" && localStorage.getItem("ead_push") ? "ok" : "todo";
  }
  async function etats() {
    const p = plateforme();
    const installee = estInstallee();
    return {
      install: installee || (S && S.installeDemandee) ? "ok" : "todo",
      notif: etatNotif(p, installee),
      geo: await etatGeo()
    };
  }

  // ---------- Schémas SVG ----------

  const svg = (h, corps, fond) => `<svg class="gd-svg" viewBox="0 0 200 ${h}" aria-hidden="true" focusable="false"><rect width="200" height="${h}" fill="${fond || "#e9ecf1"}"/>${corps}</svg>`;
  const txt = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.t || 9}" fill="${o.c || "#1f2328"}" text-anchor="${o.a || "start"}"${o.g ? ' font-weight="700"' : ""}>${s}</text>`;
  const halo = (x, y, w, h, r) => `<rect class="gd-hl" x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="none" stroke="${BLEU}" stroke-width="2.5"/>`;
  const trait = (d, c) => `<path d="${d}" fill="none" stroke="${c || "#57606a"}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`;
  const lignesPage = (y) => [0, 1, 2].map(i => `<rect x="20" y="${y + i * 13}" width="${i === 1 ? 110 : 160}" height="7" rx="3.5" fill="#cfd5dd"/>`).join("");
  function decouper(s, n) {
    const mots = s.split(" "), lignes = [];
    let l = "";
    mots.forEach(m => { if ((l + " " + m).trim().length > n && l) { lignes.push(l); l = m; } else l = (l + " " + m).trim(); });
    if (l) lignes.push(l);
    return lignes;
  }

  // Barre du bas du navigateur : « share » = Safari (bouton Partager), « menu » = Samsung Internet (bouton ☰).
  function barreBas(type) {
    const bar = `<rect y="66" width="200" height="44" fill="#fff"/><rect y="66" width="200" height="1" fill="#d0d4da"/>`;
    if (type === "share") {
      return svg(110, lignesPage(14) + bar + trait("M33 80l-7 10 7 10") + trait("M62 80l7 10-7 10") +
        trait("M93 91v10h14V91M100 99V80M95 85l5-5 5 5", "#1f2328") + `<rect x="130" y="82" width="14" height="16" rx="2" fill="none" stroke="#57606a" stroke-width="2"/>` +
        `<rect x="162" y="82" width="12" height="12" rx="2" fill="none" stroke="#57606a" stroke-width="2"/><rect x="167" y="87" width="12" height="12" rx="2" fill="#fff" stroke="#57606a" stroke-width="2"/>` +
        halo(81, 71, 38, 36, 12));
    }
    return svg(110, lignesPage(14) + bar + trait("M28 80l-7 10 7 10") + trait("M56 80l7 10-7 10") + `<circle cx="100" cy="90" r="9" fill="none" stroke="#57606a" stroke-width="2"/>` +
      `<rect x="127" y="82" width="14" height="16" rx="2" fill="none" stroke="#57606a" stroke-width="2"/>` +
      trait("M164 82h22M164 90h22M164 98h22", "#1f2328") + halo(155, 71, 38, 36, 12));
  }
  // Safari iOS 26 (barre compacte) : barre d'adresse en bas, bouton ••• à droite.
  function barreCompacte() {
    return svg(110, lignesPage(14) + `<rect x="10" y="70" width="180" height="32" rx="16" fill="#fff" stroke="#d0d4da"/>` +
      txt(90, 90, location.hostname, { a: "middle", c: "#656d76" }) + txt(30, 91, "☰", { c: "#57606a", t: 11 }) +
      [168, 176, 184].map(x => `<circle cx="${x - 4}" cy="86" r="1.8" fill="#1f2328"/>`).join("") + halo(156, 72, 32, 28, 14));
  }
  // Barre du haut (Chrome, Firefox) : menu ⋮ à droite.
  function barreHaut() {
    return svg(84, `<rect width="200" height="40" fill="#fff"/><rect y="40" width="200" height="1" fill="#d0d4da"/>` +
      `<rect x="12" y="10" width="140" height="20" rx="10" fill="#eef0f3"/>` + txt(24, 24, "ead-backstage", { t: 9, c: "#656d76" }) +
      [13, 20, 27].map(y => `<circle cx="176" cy="${y}" r="2" fill="#1f2328"/>`).join("") + halo(160, 6, 32, 28, 14) + lignesPage(54));
  }
  // Liste de choix (menu déroulant ou feuille de partage) avec une ligne mise en évidence.
  function menu(items, hl, o = {}) {
    const x = o.x || 40, w = o.w || 150, pas = 22, h = 16 + items.length * pas;
    const lignes = items.map((s, i) => {
      const y = 10 + i * pas;
      return (i === hl ? `<rect x="${x + 4}" y="${y}" width="${w - 8}" height="${pas - 2}" rx="6" fill="#e3edff"/>` : "") +
        txt(x + 14, y + 14, s, { g: i === hl, c: i === hl ? BLEU : "#1f2328" }) +
        (o.icones ? `<rect x="${x + w - 24}" y="${y + 5}" width="10" height="10" rx="2" fill="none" stroke="${i === hl ? BLEU : "#8c959f"}" stroke-width="1.6"/>` : "");
    }).join("");
    return svg(h, lignesPage(4) + `<rect x="${x}" y="4" width="${w}" height="${h - 8}" rx="10" fill="#fff" stroke="#d0d4da"/>` + lignes + halo(x + 4, 10 + hl * pas, w - 8, pas - 2, 6));
  }
  // Fenêtre de dialogue : titre, boutons empilés, un bouton mis en évidence.
  function dialogue(titre, boutons, hl) {
    const l = decouper(titre, 34);
    const h = 22 + l.length * 12 + boutons.length * 25 + 8;
    let y = 24;
    const t = l.map(s => { const r = txt(100, y, s, { a: "middle", g: true, t: 8.5 }); y += 12; return r; }).join("");
    y += 2;
    const b = boutons.map((s, i) => {
      const r = `<rect x="24" y="${y}" width="152" height="20" rx="6" fill="${i === hl ? "#e3edff" : "#f3f4f6"}"/>` +
        txt(100, y + 13.5, s, { a: "middle", g: i === hl, c: i === hl ? BLEU : "#57606a", t: 8.5 }) + (i === hl ? halo(24, y, 152, 20, 6) : "");
      y += 25;
      return r;
    }).join("");
    return svg(h, `<rect x="12" y="8" width="176" height="${h - 16}" rx="12" fill="#fff"/>` + t + b, "#b9c0cc");
  }
  function ajouterIOS() {
    return svg(128, lignesPage(4) + `<rect x="8" y="10" width="184" height="112" rx="12" fill="#fff" stroke="#d0d4da"/>` +
      txt(20, 30, "Annuler", { c: BLEU }) + txt(100, 30, "Sur l'écran d'accueil", { a: "middle", g: true, t: 8.5 }) + txt(180, 30, "Ajouter", { a: "end", g: true, c: BLEU }) + halo(142, 17, 44, 19, 9) +
      `<rect x="20" y="42" width="30" height="30" rx="8" fill="#1f2328"/>` + `<text x="35" y="63" font-size="16" text-anchor="middle">🚐</text>` +
      `<rect x="58" y="44" width="122" height="26" rx="6" fill="#eef0f3"/>` + txt(66, 61, "EAD Backstage") +
      `<rect x="16" y="82" width="168" height="1" fill="#eceef1"/>` + txt(20, 103, "Ouvrir comme app web", { t: 8.5 }) +
      `<rect x="146" y="92" width="34" height="18" rx="9" fill="#34c759"/><circle cx="171" cy="101" r="7" fill="#fff"/>`);
  }
  function iconeAppli() {
    const gris = [0, 2, 3].map(i => `<rect x="${18 + i * 44}" y="14" width="30" height="30" rx="8" fill="#ffffff" fill-opacity=".55"/>`).join("");
    return svg(84, `<rect width="200" height="84" fill="#7aa7e8"/>` + gris +
      `<rect x="62" y="14" width="30" height="30" rx="8" fill="#1f2328"/><text x="77" y="35" font-size="16" text-anchor="middle">🚐</text>` +
      txt(77, 58, "EAD Backstage", { a: "middle", t: 8, c: "#fff", g: true }) + halo(56, 8, 42, 58, 10), "#7aa7e8");
  }

  // ---------- Contenu des étapes ----------

  function sousEtapesInstall(p) {
    if (p.os === "ios") {
      return [
        { t: p.appareil === "iPad"
            ? "Touche le bouton <b>Partager</b> (carré avec une flèche vers le haut), en haut à droite de Safari."
            : "Dans Safari, touche le bouton <b>•••</b> à droite de la barre d'adresse (sur iOS 27 : le bouton <b>☰</b> à gauche de l'adresse). <i>Si tu vois déjà le bouton Partager (carré avec une flèche vers le haut), touche-le et passe à l'étape 3.</i>",
          img: p.appareil === "iPad" ? "" : barreCompacte() },
        { t: "Dans le menu, touche <b>Partager</b>.", img: p.appareil === "iPad" ? "" : menu(["Nouvel onglet", "Partager", "Rechercher dans la page", "Afficher la version pour ordinateur"], 1) },
        { t: "Fais défiler la liste et touche <b>Sur l'écran d'accueil</b>. <i>Si tu ne le vois pas : touche « Afficher plus » (ou « View More »), ou descends tout en bas de la liste, « Modifier les actions », puis ajoute-le.</i>", img: menu(["Copier", "Ajouter aux favoris", "Sur l'écran d'accueil", "Rechercher dans la page"], 2, { x: 10, w: 180, icones: true }) },
        { t: "Vérifie que <b>Ouvrir comme app web</b> est activé, puis touche <b>Ajouter</b>, en haut à droite.", img: ajouterIOS() },
        { t: "Ferme Safari et <b>ouvre l'appli depuis sa nouvelle icône</b>. Tu devras te reconnecter une fois (même identifiant, même code) ; ce guide reviendra pour finir les réglages.", img: iconeAppli() }
      ];
    }
    if (p.os === "android" && p.nav === "samsung") {
      return [
        { t: "Touche le menu <b>☰</b>, en bas à droite de Samsung Internet.", img: barreBas("menu") },
        { t: "Choisis <b>Ajouter la page à</b>.", img: menu(["Imprimer", "Ajouter la page à", "Partager", "Paramètres"], 1) },
        { t: "Puis <b>Écran d'accueil</b>.", img: menu(["Favoris", "Page de démarrage", "Écran d'accueil", "Dossier"], 2) },
        { t: "Confirme avec <b>Ajouter</b>.", img: dialogue("Ajouter à l'écran d'accueil", ["Annuler", "Ajouter"], 1) },
        { t: "<b>Ouvre l'appli depuis sa nouvelle icône</b> sur l'écran d'accueil.", img: iconeAppli() }
      ];
    }
    if (p.os === "android") {
      const ff = p.nav === "firefox";
      return [
        { t: "Touche le menu <b>⋮</b>, en haut à droite du navigateur.", img: barreHaut() },
        { t: ff ? "Choisis <b>Installer</b>." : "Choisis <b>Installer l'application</b> (ou « Ajouter à l'écran d'accueil »).", img: menu(["Nouvel onglet", ff ? "Partager" : "Historique", ff ? "Installer" : "Installer l'application", "Paramètres"], 2) },
        { t: ff ? "Confirme avec <b>Ajouter</b>." : "Confirme avec <b>Installer</b>.", img: dialogue(ff ? "Ajouter à l'écran d'accueil" : "Installer l'application ?", ["Annuler", ff ? "Ajouter" : "Installer"], 1) },
        { t: "<b>Ouvre l'appli depuis sa nouvelle icône</b> sur l'écran d'accueil ou dans la liste des applis.", img: iconeAppli() }
      ];
    }
    return [{ t: "Dans Chrome ou Edge, clique sur l'icône d'installation dans la barre d'adresse (ou menu ⋮ puis « Installer »).", img: "" }];
  }

  function listeEtapes(p) {
    const e = S.etats;
    const liste = [{ id: "install", icone: "📲", titre: "Installer l'appli", etat: e.install,
      pourquoi: p.os === "ios"
        ? "Elle s'ouvre en plein écran, comme une vraie appli. <b>Sur iPhone, c'est indispensable pour recevoir les notifications.</b>"
        : "Elle s'ouvre en plein écran, démarre plus vite et reste utilisable avec un réseau faible." }];
    if (e.notif !== "indispo") liste.push({ id: "notif", icone: "🔔", titre: "Autoriser les notifications", etat: e.notif,
      pourquoi: "Tu es prévenu dès qu'un run t'est attribué ou change, même quand l'appli est fermée." });
    if (e.geo !== "indispo") liste.push({ id: "geo", icone: "📍", titre: "Autoriser la localisation", etat: e.geo,
      pourquoi: "Indispensable pour les runners : le dispatch voit où tu es et l'arrivée est détectée toute seule. La position n'est envoyée que pendant ton service, appli ouverte, et elle n'est pas conservée après le festival." });
    return liste;
  }

  const CHIP = { ok: ["ok", "✅ Déjà fait"], todo: ["todo", "À faire"], bloque: ["ko", "⚠️ Bloqué"], verrou: ["lock", "🔒 Après l'installation"] };
  const chip = etat => `<span class="gd-chip ${CHIP[etat][0]}">${CHIP[etat][1]}</span>`;
  const sous = liste => `<ol class="gd-sous">${liste.map((s, i) => `<li><span class="gd-n">${i + 1}</span><div><p>${s.t}</p>${s.img || ""}</div></li>`).join("")}</ol>`;
  const aide = (titre, html) => `<div class="gd-aide"><b>${titre}</b><p>${html}</p></div>`;

  function corpsInstall(p) {
    if (S.etats.install === "ok") {
      return S.installeDemandee && !estInstallee()
        ? `<div class="gd-ok">Installée ✅ <p>Ferme cet onglet et <b>ouvre l'appli depuis son icône</b> : les réglages suivants se font depuis l'icône.</p></div>`
        : `<div class="gd-ok">L'appli est déjà installée sur cet appareil ✅</div>`;
    }
    let h = "";
    if (p.os === "ios" && p.nav === "autre") {
      h += aide("Tu n'es pas dans Safari", `Sur iPhone, l'installation est la plus fiable depuis <b>Safari</b>. Copie le lien, ouvre Safari et colle-le dans la barre d'adresse.<br><button class="bouton gris" data-gd="copier">Copier le lien</button>`);
    }
    if (invite) h += `<div class="gd-action"><button class="bouton" data-gd="install">Installer maintenant</button><p>Ou à la main, en suivant les étapes ci-dessous.</p></div>`;
    h += sous(sousEtapesInstall(p));
    if (p.os === "autre") h += aide("Sur ordinateur", "Ce guide est surtout fait pour les téléphones. Tu peux passer cette étape.");
    return h;
  }

  function corpsNotif(p) {
    const etat = S.etats.notif;
    if (etat === "ok") return `<div class="gd-ok">Les notifications sont activées sur cet appareil ✅ <p>Tu peux vérifier que tout marche avec le bouton « Tester » de l'onglet Moi.</p></div>`;
    if (etat === "verrou") return aide("À faire après l'installation", "Sur iPhone et iPad, les notifications ne marchent que depuis l'icône de l'écran d'accueil (iOS 16.4 ou plus récent). Installe d'abord l'appli, ouvre-la depuis son icône, puis reviens ici.");
    if (etat === "bloque") {
      const comment = p.os === "ios"
        ? "Ouvre les <b>Réglages</b> de l'iPhone → <b>Notifications</b> → <b>EAD Backstage</b> → active <b>Autoriser les notifications</b>."
        : "Appui long sur l'icône de l'appli → <b>Infos de l'appli</b> → <b>Notifications</b> → active-les. (Dans le navigateur : touche le cadenas à gauche de l'adresse → Autorisations.)";
      return aide("Les notifications sont bloquées", comment + "<br>Reviens ensuite dans l'appli : la vérification se refait toute seule.") +
        `<div class="gd-action"><button class="bouton gris" data-gd="reverifier">J'ai changé le réglage : revérifier</button></div>`;
    }
    const img = p.os === "ios"
      ? dialogue("« EAD Backstage » souhaite vous envoyer des notifications", ["Ne pas autoriser", "Autoriser"], 1)
      : dialogue("Autoriser EAD Backstage à vous envoyer des notifications ?", ["Autoriser", "Ne pas autoriser"], 0);
    return `<div class="gd-action"><button class="bouton" data-gd="notif"${S.enCours ? " disabled" : ""}>Activer les notifications</button></div>
      <p class="gd-lien">Une fenêtre comme celle-ci va s'afficher : choisis <b>Autoriser</b>.</p>${img}`;
  }

  function corpsGeo(p) {
    const etat = S.etats.geo;
    if (etat === "ok") return `<div class="gd-ok">La localisation est autorisée ✅</div>`;
    if (etat === "bloque") {
      const comment = p.os === "ios"
        ? "Ouvre les <b>Réglages</b> → <b>Confidentialité et sécurité</b> → <b>Service de localisation</b> : vérifie qu'il est activé, puis ouvre <b>EAD Backstage</b> (ou <b>Safari</b>) et choisis <b>Lorsque l'app est active</b>."
        : "Appui long sur l'icône de l'appli → <b>Infos de l'appli</b> → <b>Autorisations</b> → <b>Position</b> → <b>Autoriser seulement si l'appli est en cours d'utilisation</b>, avec <b>Utiliser la position exacte</b> activé.";
      return aide("La localisation est refusée", comment + "<br>Si rien ne change, ferme complètement l'appli et rouvre-la.") +
        `<div class="gd-action"><button class="bouton gris" data-gd="reverifier">J'ai changé le réglage : revérifier</button></div>`;
    }
    const img = p.os === "ios"
      ? dialogue("« EAD Backstage » souhaite utiliser votre position", ["Autoriser", "Ne pas autoriser"], 0)
      : dialogue("Autoriser EAD Backstage à accéder à la position de cet appareil ?", ["Pendant l'utilisation de l'appli", "Seulement cette fois", "Ne pas autoriser"], 0);
    return `<div class="gd-action"><button class="bouton" data-gd="geo"${S.enCours ? " disabled" : ""}>Activer la localisation</button></div>
      <p class="gd-lien">Une fenêtre comme celle-ci va s'afficher : choisis ${p.os === "ios" ? "<b>Autoriser</b> (ou « Lorsque l'app est active »)" : "<b>Pendant l'utilisation de l'appli</b>, en gardant la position <b>Précise</b>"}.</p>${img}`;
  }

  // ---------- Affichage ----------

  function rendre() {
    if (!boite) return;
    const p = plateforme();
    const etapes = listeEtapes(p);
    const tousOk = etapes.every(e => e.etat === "ok");
    const dernier = S.vue >= etapes.length - 1 || etapes.slice(S.vue + 1).every(e => e.etat === "ok");
    const scroll = boite.querySelector(".gd-corps");
    const haut = scroll ? scroll.scrollTop : 0;
    let corps, bas;
    if (S.vue < 0) {
      const prenom = (A.moi && A.moi.nom ? String(A.moi.nom).split(" ")[0] : "");
      const plat = p.os === "autre" ? "💻 Ordinateur" : `📱 ${p.appareil} · ${nomNavigateur(p)}`;
      corps = `<h2>${prenom ? "Bienvenue " + esc(prenom) + " 👋" : "Bienvenue 👋"}</h2>
        <p>${tousOk ? "Tout est déjà en ordre sur cet appareil." : "Quelques réglages rapides (2 minutes) pour que l'appli te prévienne et suive tes runs."}</p>
        <div class="gd-plat">${plat}</div>
        <ul class="gd-liste">${etapes.map((e, i) => `<li><span class="gd-ico">${e.icone}</span><span class="gd-tit">${e.titre}</span>${chip(e.etat)}</li>`).join("")}</ul>
        <p class="gd-lien">Tu pourras rouvrir ce guide à tout moment depuis l'onglet <b>Moi</b>.</p>`;
      bas = tousOk
        ? `<button class="bouton" data-gd="fin">Tout est en ordre, fermer</button>`
        : `<button class="bouton gris" data-gd="tout-fait">Tout est déjà fait</button><button class="bouton" data-gd="start">C'est parti →</button>`;
    } else {
      const e = etapes[S.vue];
      const contenu = e.id === "install" ? corpsInstall(p) : e.id === "notif" ? corpsNotif(p) : corpsGeo(p);
      corps = `<div class="gd-sup">Étape ${S.vue + 1} sur ${etapes.length} ${chip(e.etat)}</div>
        <h2>${e.icone} ${e.titre}</h2><p class="gd-why">${e.pourquoi}</p>${contenu}`;
      const suivant = dernier ? "Terminer" : (e.etat === "ok" ? "Suivant →" : "Plus tard →");
      bas = `<button class="bouton gris" data-gd="retour">← Retour</button><button class="bouton${e.etat === "ok" ? "" : " gris"}" data-gd="suivant">${suivant}</button>`;
    }
    const puces = etapes.map((e, i) => `<i class="${i === S.vue ? "cur" : ""} ${e.etat === "ok" ? "ok" : ""}"></i>`).join("");
    boite.innerHTML = `<div class="gd-boite">
      <div class="gd-haut"><b>Guide de démarrage</b><button class="gd-x" data-gd="fermer">Passer ✕</button></div>
      <div class="gd-puces">${puces}</div>
      <div class="gd-corps">${corps}</div>
      <div class="gd-bas">${bas}</div></div>`;
    boite.querySelector(".gd-corps").scrollTop = haut;
  }

  async function rafraichir() {
    if (!S) return;
    S.etats = await etats();
    rendre();
  }

  function prochaineAFaire(depuis) {
    const etapes = listeEtapes(plateforme());
    for (let i = depuis; i < etapes.length; i++) if (etapes[i].etat !== "ok") return i;
    return -1;
  }

  async function agir(action) {
    if (!S) return;
    if (action === "fermer" || action === "tout-fait" || action === "fin") return fermer(true);
    if (action === "start") { const i = prochaineAFaire(0); S.vue = i < 0 ? 0 : i; return rendre(); }
    if (action === "retour") { S.vue -= 1; return rendre(); }
    if (action === "suivant") {
      const i = prochaineAFaire(S.vue + 1);
      if (i < 0) return terminer();
      S.vue = i;
      return rendre();
    }
    if (action === "reverifier") return rafraichir();
    if (action === "copier") {
      try { await navigator.clipboard.writeText(location.origin + location.pathname); toast("Lien copié : colle-le dans Safari"); }
      catch (e) { toast("Copie impossible : sélectionne l'adresse en haut du navigateur.", true); }
      return;
    }
    if (action === "install" && invite) {
      const demande = invite;
      invite = null;
      demande.prompt();
      const choix = await demande.userChoice.catch(() => ({}));
      if (choix.outcome === "accepted") S.installeDemandee = true;
      return rafraichir();
    }
    if (action === "notif") {
      S.enCours = true; rendre();
      await activerNotifs(false);
      S.enCours = false;
      return rafraichir();
    }
    if (action === "geo") {
      S.enCours = true; rendre();
      await new Promise(fin => navigator.geolocation.getCurrentPosition(
        () => { try { localStorage.setItem(CLE_GEO, "ok"); } catch (e) { /* tant pis */ } fin(); },
        err => { if (err.code === 1) toast("Localisation refusée sur cet appareil.", true); fin(); },
        { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 }));
      S.enCours = false;
      return rafraichir();
    }
  }

  function terminer() {
    const toutOk = Object.values(S.etats).every(v => v === "ok" || v === "indispo");
    fermer(true);
    toast(toutOk ? "Tout est prêt ✅" : "Tu peux rouvrir le guide depuis l'onglet Moi.");
  }

  // ---------- Ouverture / fermeture ----------

  async function ouvrir() {
    if (boite) return;
    S = { vue: -1, etats: null, installeDemandee: false, enCours: false };
    S.etats = await etats();
    boite = document.createElement("div");
    boite.id = "guide";
    boite.className = "guide";
    boite.setAttribute("role", "dialog");
    boite.setAttribute("aria-modal", "true");
    boite.addEventListener("click", e => {
      const b = e.target.closest("[data-gd]");
      if (b) agir(b.dataset.gd);
    });
    document.body.appendChild(boite);
    document.body.classList.add("gd-ouvert");
    rendre();
  }

  // vu = true : on retient que le guide a été montré (il ne s'ouvrira plus tout seul).
  function fermer(vu) {
    if (vu) { try { localStorage.setItem(CLE_VU, "1"); } catch (e) { /* stockage plein */ } }
    if (boite) boite.remove();
    boite = null;
    S = null;
    document.body.classList.remove("gd-ouvert");
  }

  // Après la connexion : s'ouvre seul une fois, sur téléphone, et seulement s'il reste quelque chose à régler.
  async function proposer() {
    try { if (localStorage.getItem(CLE_VU) || boite) return; } catch (e) { return; }
    if (plateforme().os === "autre") return;
    S = { vue: -1, etats: null, installeDemandee: false, enCours: false };
    const e = await etats();
    S = null;
    if (Object.values(e).every(v => v === "ok" || v === "indispo")) { try { localStorage.setItem(CLE_VU, "1"); } catch (err) { /* stockage plein */ } return; }
    ouvrir();
  }

  // Au retour dans l'appli (après un tour dans les réglages du téléphone) : on revérifie.
  document.addEventListener("visibilitychange", () => { if (boite && document.visibilityState === "visible") rafraichir(); });

  return { ouvrir, fermer: () => fermer(false), proposer };
})();
window.Guide = Guide; // un « const » global n'est pas visible via window.Guide (app.js le teste ainsi)
